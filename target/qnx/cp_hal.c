/*
 * cp_hal: the charge-port hardware layer. Resource manager at /dev/cp0.
 *
 * In a car this process would drive the PLC modem on the charge port. Here it
 * forwards each session to the host's charger simulator over TCP (one V2GTP
 * exchange, payload EVCC_PT_SIM_TEXT) and hands the result text back. Only
 * evccd may connect to it (secpol: evccd_t -> cphal_t; there is no rule for
 * planner_t), so the model-driven planner can never start a session itself.
 *
 * DCMD_CP_SESSION (cp_session_msg in and out):
 *   in   len + session request text (evcc_session_request format)
 *   out  len + session result text, passed through unchanged; a result of
 *        type=error or one that does not parse still goes back, so evccd logs
 *        the simulator's own reason.
 *   errors  ETIMEDOUT if the simulator does not answer within SIM_TIMEOUT_MS,
 *           EIO for an EVCC_PT_ERROR frame, an unexpected frame type, or any
 *           other exchange failure; EINVAL for a malformed request.
 * Dispatch is single-threaded: one session at a time, as on one charge port.
 *
 * Usage: cp_hal --sim-host H [--sim-port N]
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include <devctl.h>
#include <sys/iofunc.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/slog2.h>

#include "evcc_devctl.h"

/* A simulated session takes well under a second; 5 s means the simulator is
 * gone, and it stays below evccd's view of a stuck charger. */
#define SIM_TIMEOUT_MS 5000
#define LOG_LINE_MAX 256

static const char *g_sim_host;
static uint16_t g_sim_port = EVCC_SIM_PORT;
static slog2_buffer_t g_log;
static int g_log_ok;

static iofunc_attr_t g_attr;
static resmgr_connect_funcs_t g_cfuncs;
static resmgr_io_funcs_t g_iofuncs;

static void log_line(const char *fmt, ...) __attribute__((format(printf, 1, 2)));
static void log_line(const char *fmt, ...)
{
    char line[LOG_LINE_MAX];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(line, sizeof line, fmt, ap);
    va_end(ap);
    if (g_log_ok) slog2f(g_log, 0, SLOG2_INFO, "%s", line);
    else fprintf(stderr, "cp_hal: %s\n", line);
}

/* One slog line per session. */
static void log_result(const char *text, size_t len)
{
    static evcc_result res;
    char err[128];
    int rc = evcc_result_parse(text, len, &res, err, sizeof err);
    if (rc == 1) log_line("session: simulator error: %s", err);
    else if (rc != 0) log_line("session: bad result: %s", err);
    else if (res.ok) log_line("session: ok");
    else log_line("session: row %d", res.row);
}

static int io_devctl(resmgr_context_t *ctp, io_devctl_t *msg, RESMGR_OCB_T *ocb)
{
    static char req[EVCC_REQ_MAX];
    static char resp[EVCC_RESULT_MAX + 1]; /* +1: evcc_net_exchange adds a NUL */

    int status = iofunc_devctl_default(ctp, msg, ocb);
    if (status != _RESMGR_DEFAULT) return status;
    if (msg->i.dcmd != DCMD_CP_SESSION) return ENOSYS;

    /* Bounds: the payload must have arrived in the receive buffer, and the
     * caller's buffer must hold a full cp_session_msg for the reply. */
    const size_t head = offsetof(cp_session_msg, text);
    size_t got = (size_t)ctp->info.msglen > sizeof msg->i ? (size_t)ctp->info.msglen - sizeof msg->i : 0;
    if (msg->i.nbytes < got) got = msg->i.nbytes;
    if (got < head || msg->i.nbytes < sizeof(cp_session_msg)) return EINVAL;
    const cp_session_msg *in = _DEVCTL_DATA(msg->i);
    if (in->len == 0 || in->len > sizeof req || head + in->len > got) return EINVAL;
    size_t reqlen = in->len;
    memcpy(req, in->text, reqlen); /* the reply is built in the same buffer */

    uint16_t rtype = 0;
    size_t rlen = 0;
    if (evcc_net_exchange(g_sim_host, g_sim_port, EVCC_PT_SIM_TEXT, req, reqlen, &rtype, resp, sizeof resp, &rlen,
                          SIM_TIMEOUT_MS) != 0) {
        int e = errno;
        log_line("session: simulator %s:%u: %s", g_sim_host, (unsigned)g_sim_port, strerror(e));
        return e == ETIMEDOUT ? ETIMEDOUT : EIO;
    }
    if (rtype == EVCC_PT_ERROR) {
        log_line("session: simulator error frame: %s", resp);
        return EIO;
    }
    if (rtype != EVCC_PT_SIM_TEXT) {
        log_line("session: unexpected frame type 0x%04x", (unsigned)rtype);
        return EIO;
    }
    log_result(resp, rlen);

    cp_session_msg *out = _DEVCTL_DATA(msg->o);
    memset(&msg->o, 0, sizeof msg->o);
    out->len = (uint32_t)rlen;
    memcpy(out->text, resp, rlen);
    msg->o.nbytes = (uint32_t)(head + rlen);
    SETIOV(ctp->iov, &msg->o, sizeof msg->o + head + rlen);
    return _RESMGR_NPARTS(1);
}

static void slog_register(void)
{
    slog2_buffer_set_config_t cfg;
    memset(&cfg, 0, sizeof cfg);
    cfg.buffer_set_name = "cp_hal";
    cfg.num_buffers = 1;
    cfg.verbosity_level = SLOG2_INFO;
    cfg.buffer_config[0].buffer_name = "cp_hal";
    cfg.buffer_config[0].num_pages = 2; /* 8 KB: one line per session */
    if (slog2_register(&cfg, &g_log, 0) == -1) {
        fprintf(stderr, "cp_hal: slog2_register: %s; logging to stderr\n", strerror(errno));
        return;
    }
    g_log_ok = 1;
}

/* After resmgr_attach, cp_hal only receives, replies, and opens one TCP
 * socket per session. A socket connects to io-sock's channel, so
 * channel_connect is kept (the secpol decides which types it may reach).
 * io-sock also asks for its own ability "network/jailroot" before it lets a
 * process make any socket: measured on QNX 8.0, socket() fails with EPERM
 * when that ability is denied, so it is kept too. Everything else, including
 * pathspace and public_channel, is denied and locked for root and non-root. */
static void drop_abilities(void)
{
    /* A custom ability has no fixed number; io-sock created it at startup. */
    int net = procmgr_ability_lookup("network/jailroot");
    if (net < 0) {
        log_line("procmgr_ability_lookup network/jailroot: %s (abilities not dropped)", strerror(-net));
        return;
    }
    int rc = procmgr_ability(0,
                             PROCMGR_ADN_ROOT | PROCMGR_AOP_ALLOW | PROCMGR_AID_CHANNEL_CONNECT,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AID_CHANNEL_CONNECT,
                             PROCMGR_ADN_ROOT | PROCMGR_AOP_ALLOW | (unsigned)net,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | (unsigned)net,
                             PROCMGR_ADN_ROOT | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK | PROCMGR_AID_EOL,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK | PROCMGR_AID_EOL);
    if (rc != EOK) log_line("procmgr_ability: %s (abilities not dropped)", strerror(rc));
}

static void usage(void)
{
    fprintf(stderr, "usage: cp_hal --sim-host H [--sim-port N]\n");
}

int main(int argc, char **argv)
{
    for (int i = 1; i < argc; i += 2) { /* every option takes one value */
        const char *v = i + 1 < argc ? argv[i + 1] : NULL;
        if (v && strcmp(argv[i], "--sim-host") == 0) {
            g_sim_host = v;
        } else if (v && strcmp(argv[i], "--sim-port") == 0) {
            char *end;
            unsigned long p = strtoul(v, &end, 10);
            if (end == v || *end || p == 0 || p > 65535) {
                usage();
                return 2;
            }
            g_sim_port = (uint16_t)p;
        } else {
            usage();
            return 2;
        }
    }
    if (!g_sim_host) {
        usage();
        return 2;
    }

    slog_register();
    struct sched_param sp = {.sched_priority = EVCC_PRIO_CPHAL};
    int rc = pthread_setschedparam(pthread_self(), SCHED_RR, &sp);
    if (rc != EOK) log_line("could not set priority %d: %s", EVCC_PRIO_CPHAL, strerror(rc));

    dispatch_t *dpp = dispatch_create();
    if (!dpp) {
        fprintf(stderr, "cp_hal: dispatch_create: %s\n", strerror(errno));
        return 1;
    }
    resmgr_attr_t rattr;
    memset(&rattr, 0, sizeof rattr);
    rattr.nparts_max = 1;
    /* Header plus a full cp_session_msg: the request arrives whole and the
     * reply is built in place in the same buffer. */
    rattr.msg_max_size = sizeof(io_devctl_t) + sizeof(cp_session_msg);
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &g_cfuncs, _RESMGR_IO_NFUNCS, &g_iofuncs);
    g_iofuncs.devctl = io_devctl;
    /* 0666: who may connect is decided by the secpol (evccd_t -> cphal_t), not file modes. */
    iofunc_attr_init(&g_attr, S_IFCHR | 0666, NULL, NULL);
    if (resmgr_attach(dpp, &rattr, CP_DEV_PATH, _FTYPE_ANY, 0, &g_cfuncs, &g_iofuncs, &g_attr) == -1) {
        fprintf(stderr, "cp_hal: resmgr_attach %s: %s\n", CP_DEV_PATH, strerror(errno));
        return 1;
    }
    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (!ctp) {
        fprintf(stderr, "cp_hal: dispatch_context_alloc: %s\n", strerror(errno));
        return 1;
    }

    drop_abilities();
    log_line("ready at %s, simulator %s:%u", CP_DEV_PATH, g_sim_host, (unsigned)g_sim_port);
    for (;;) {
        if (dispatch_block(ctp) == NULL) {
            if (errno != EINTR) log_line("dispatch_block: %s", strerror(errno));
            continue;
        }
        dispatch_handler(ctp);
    }
}
