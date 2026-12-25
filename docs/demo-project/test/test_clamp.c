#include "check.h"
#include "clamp.h"

int main(void) {
    CHECK_EQ(clamp(5, 0, 10), 5);
    CHECK_EQ(clamp(-3, 0, 10), 0);
    CHECK_EQ(clamp(15, 0, 10), 10);
    CHECK_EQ(clamp(0, 0, 10), 0);
    CHECK_EQ(clamp(10, 0, 10), 10);
    return CHECK_DONE();
}
