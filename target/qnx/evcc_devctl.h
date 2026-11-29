/*
 * devctl() interface of /dev/evcc (evccd) and /dev/cp0 (cp-hal).
 *
 * The message bodies are the text formats in target/evcc/evcc.h. Sizes stay
 * under 16383 bytes because the dcmd size field is 14 bits.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#ifndef EVCC_DEVCTL_H
#define EVCC_DEVCTL_H

#include <devctl.h>
#include <stdint.h>

#include "../evcc/evcc.h"

#define EVCC_DEV_PATH "/dev/evcc"
#define CP_DEV_PATH "/dev/cp0"
#define EVCC_HISTORY_DIR "/var/evcc/chargers"

/* Scheduling priorities from design.md: the decision path outranks the planner. */
#define EVCC_PRIO_EVCCD 40
#define EVCC_PRIO_CPHAL 40
#define EVCC_PRIO_PLANNER 10

/* GET_JOB (planner -> evccd, data comes back). evccd holds the reply until a
 * job exists, so the planner stays REPLY-blocked; evccd's io_unblock handler
 * answers EINTR if the planner is signaled or killed while it waits. */
typedef struct {
    uint32_t epoch;
    uint32_t len;                  /* bytes used in text, no NUL counted */
    char text[EVCC_JOB_MAX];
} evcc_job_msg;

/* SET_PLAN (planner -> evccd). Errors: ETIME when the epoch is stale or the
 * deadline already fired, EINVAL when the text does not parse. */
typedef struct {
    uint32_t epoch;
    uint32_t len;
    char text[EVCC_PLAN_TEXT_MAX];
} evcc_plan_msg;

/* CP_SESSION (evccd -> cp-hal, both ways): in = session request text,
 * out = session result text. Errors: EIO when the simulator cannot be
 * reached or answers with type=error, ETIMEDOUT when it does not answer. */
typedef struct {
    uint32_t len;
    char text[EVCC_RESULT_MAX];
} cp_session_msg;

#define DCMD_EVCC_GET_JOB __DIOF(_DCMD_MISC, 0x01, evcc_job_msg)
#define DCMD_EVCC_SET_PLAN __DIOT(_DCMD_MISC, 0x02, evcc_plan_msg)
#define DCMD_CP_SESSION __DIOTF(_DCMD_MISC, 0x10, cp_session_msg)

#endif
