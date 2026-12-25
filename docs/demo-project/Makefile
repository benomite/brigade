CC ?= cc
CFLAGS += -std=c99 -Wall -Wextra -Isrc -Itest

SOURCES := $(wildcard src/*.c)
OBJECTS := $(patsubst src/%.c,build/%.o,$(SOURCES))
TEST_SOURCES := $(wildcard test/test_*.c)
TEST_BINARIES := $(patsubst test/%.c,build/%,$(TEST_SOURCES))

.PHONY: all test clean

all: build/libdemo.a

build/libdemo.a: $(OBJECTS)
	ar rcs $@ $(OBJECTS)

build/%.o: src/%.c
	@mkdir -p build
	$(CC) $(CFLAGS) -c $< -o $@

build/test_%: test/test_%.c build/libdemo.a
	$(CC) $(CFLAGS) $< build/libdemo.a -o $@

test: $(TEST_BINARIES)
	@for t in $(TEST_BINARIES); do ./$$t || exit 1; done

clean:
	rm -rf build
