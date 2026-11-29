/*
 * V2GTP framing and the one-request, one-reply TCP exchange that cp-hal
 * (to the simulator) and planner (to the host bridge) use.
 *
 * POSIX only: getaddrinfo, socket, non-blocking connect, poll and
 * clock_gettime(CLOCK_MONOTONIC). Builds unchanged on macOS and QNX 8.0;
 * on QNX link with -lsocket.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#define _POSIX_C_SOURCE 200809L
#ifdef __APPLE__
#define _DARWIN_C_SOURCE /* SO_NOSIGPIPE is hidden under strict POSIX on macOS */
#endif

#include "evcc.h"

#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

/* V2GTP version 0x01 and its bitwise inverse (ISO 15118-2, 7.8.3). */
#define V2GTP_VERSION 0x01u
#define V2GTP_INVERSE 0xFEu

void evcc_frame_header(uint8_t hdr[EVCC_V2GTP_HEADER_LEN], uint16_t type, uint32_t len)
{
    hdr[0] = V2GTP_VERSION;
    hdr[1] = V2GTP_INVERSE;
    hdr[2] = (uint8_t)(type >> 8);
    hdr[3] = (uint8_t)type;
    hdr[4] = (uint8_t)(len >> 24);
    hdr[5] = (uint8_t)(len >> 16);
    hdr[6] = (uint8_t)(len >> 8);
    hdr[7] = (uint8_t)len;
}

int evcc_frame_parse_header(const uint8_t hdr[EVCC_V2GTP_HEADER_LEN], uint16_t *type, uint32_t *len)
{
    if (hdr[0] != V2GTP_VERSION || hdr[1] != V2GTP_INVERSE) {
        return -1;
    }
    uint32_t n = ((uint32_t)hdr[4] << 24) | ((uint32_t)hdr[5] << 16) | ((uint32_t)hdr[6] << 8) |
                 (uint32_t)hdr[7];
    if (n > EVCC_MAX_PAYLOAD) {
        return -1;
    }
    *type = (uint16_t)(((unsigned)hdr[2] << 8) | (unsigned)hdr[3]);
    *len = n;
    return 0;
}

/* ---- exchange ------------------------------------------------------------- */

static int64_t now_ms(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (int64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

/* Milliseconds left before the deadline, or 0 when it has passed. */
static int remaining_ms(int64_t deadline)
{
    int64_t left = deadline - now_ms();
    return left > 0 ? (int)left : 0;
}

/* Wait until fd is ready for `events` or the deadline passes. 0, or -1 with errno. */
static int wait_fd(int fd, short events, int64_t deadline)
{
    for (;;) {
        int left = remaining_ms(deadline);
        if (left == 0) {
            errno = ETIMEDOUT;
            return -1;
        }
        struct pollfd pfd = { fd, events, 0 };
        int r = poll(&pfd, 1, left);
        if (r > 0) {
            return 0; /* readable, writable, or an error the next call reports */
        }
        if (r == 0) {
            errno = ETIMEDOUT;
            return -1;
        }
        if (errno != EINTR) {
            return -1;
        }
    }
}

static int connect_one(const struct addrinfo *ai, int64_t deadline)
{
    int fd = socket(ai->ai_family, ai->ai_socktype, ai->ai_protocol);
    if (fd < 0) {
        return -1;
    }
#ifdef SO_NOSIGPIPE
    int one = 1;
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one);
#endif
    int flags = fcntl(fd, F_GETFL, 0);
    if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) < 0) {
        int e = errno;
        close(fd);
        errno = e;
        return -1;
    }
    if (connect(fd, ai->ai_addr, ai->ai_addrlen) != 0) {
        if (errno != EINPROGRESS && errno != EINTR) {
            int e = errno;
            close(fd);
            errno = e;
            return -1;
        }
        if (wait_fd(fd, POLLOUT, deadline) != 0) {
            int e = errno;
            close(fd);
            errno = e;
            return -1;
        }
        int soerr = 0;
        socklen_t sl = sizeof soerr;
        if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &soerr, &sl) != 0 || soerr != 0) {
            int e = soerr != 0 ? soerr : errno;
            close(fd);
            errno = e;
            return -1;
        }
    }
    return fd;
}

static int send_all(int fd, const uint8_t *p, size_t n, int64_t deadline)
{
#ifdef MSG_NOSIGNAL
    const int flags = MSG_NOSIGNAL;
#else
    const int flags = 0;
#endif
    while (n > 0) {
        ssize_t w = send(fd, p, n, flags);
        if (w > 0) {
            p += w;
            n -= (size_t)w;
            continue;
        }
        if (w < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
            return -1;
        }
        if (wait_fd(fd, POLLOUT, deadline) != 0) {
            return -1;
        }
    }
    return 0;
}

/* Read exactly n bytes. A peer that closes early sent a truncated frame: EPROTO. */
static int recv_all(int fd, uint8_t *p, size_t n, int64_t deadline)
{
    while (n > 0) {
        ssize_t r = recv(fd, p, n, 0);
        if (r > 0) {
            p += r;
            n -= (size_t)r;
            continue;
        }
        if (r == 0) {
            errno = EPROTO;
            return -1;
        }
        if (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
            return -1;
        }
        if (wait_fd(fd, POLLIN, deadline) != 0) {
            return -1;
        }
    }
    return 0;
}

static int exchange_fd(int fd, uint16_t type, const char *req, size_t reqlen, uint16_t *rtype,
                       char *resp, size_t cap, size_t *rlen, int64_t deadline)
{
    uint8_t hdr[EVCC_V2GTP_HEADER_LEN];
    evcc_frame_header(hdr, type, (uint32_t)reqlen);
    if (send_all(fd, hdr, sizeof hdr, deadline) != 0 ||
        send_all(fd, (const uint8_t *)req, reqlen, deadline) != 0) {
        return -1;
    }
    if (recv_all(fd, hdr, sizeof hdr, deadline) != 0) {
        return -1;
    }
    uint16_t t = 0;
    uint32_t n = 0;
    if (evcc_frame_parse_header(hdr, &t, &n) != 0) {
        errno = EPROTO;
        return -1;
    }
    if ((size_t)n >= cap) {
        errno = EMSGSIZE;
        return -1;
    }
    if (recv_all(fd, (uint8_t *)resp, n, deadline) != 0) {
        return -1;
    }
    resp[n] = '\0';
    *rtype = t;
    *rlen = n;
    return 0;
}

int evcc_net_exchange(const char *host, uint16_t port, uint16_t type, const char *req, size_t reqlen,
                      uint16_t *rtype, char *resp, size_t cap, size_t *rlen, int timeout_ms)
{
    int64_t deadline = now_ms() + (timeout_ms > 0 ? timeout_ms : 0);
    if (reqlen > EVCC_MAX_PAYLOAD || cap == 0) {
        errno = EMSGSIZE;
        return -1;
    }

    char portstr[8];
    snprintf(portstr, sizeof portstr, "%u", (unsigned)port);
    struct addrinfo hints;
    memset(&hints, 0, sizeof hints);
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_flags = AI_NUMERICSERV;
    struct addrinfo *list = NULL;
    if (getaddrinfo(host, portstr, &hints, &list) != 0 || list == NULL) {
        errno = EHOSTUNREACH;
        return -1;
    }

    int fd = -1;
    int last = ECONNREFUSED;
    for (const struct addrinfo *ai = list; ai != NULL; ai = ai->ai_next) {
        fd = connect_one(ai, deadline);
        if (fd >= 0) {
            break;
        }
        last = errno;
        if (last == ETIMEDOUT) {
            break; /* the overall budget is spent; do not try other addresses */
        }
    }
    freeaddrinfo(list);
    if (fd < 0) {
        errno = last;
        return -1;
    }

    int rc = exchange_fd(fd, type, req, reqlen, rtype, resp, cap, rlen, deadline);
    int e = errno;
    close(fd);
    errno = e;
    return rc;
}
