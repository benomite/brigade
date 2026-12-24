#ifndef CHECK_H
#define CHECK_H

#include <stdio.h>

static int failures = 0;

/* One line a failure, "FAIL <file>:<line>: <call> expected <n>, got <n>": the line a cook reads in a red CI. */
#define CHECK_EQ(call, want)                                                          \
    do {                                                                              \
        int got_ = (call), want_ = (want);                                            \
        if (got_ != want_) {                                                          \
            printf("FAIL %s:%d: %s expected %d, got %d\n", __FILE__, __LINE__, #call, want_, got_); \
            failures++;                                                               \
        }                                                                             \
    } while (0)

/* The test program's exit code: 0 when every check held. */
#define CHECK_DONE() (failures == 0 ? (printf("ok %s\n", __FILE__), 0) : 1)

#endif
