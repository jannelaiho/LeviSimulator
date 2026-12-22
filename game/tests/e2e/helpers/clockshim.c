// Linux only. Preloaded into workerd by tools/run-e2e.sh --clock: adds the seconds in $LEVI_CLOCK_FILE to the wall clock.
// Not libfaketime, which hangs workerd at start. Raw syscalls, so nothing here calls back into an overridden function.
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdlib.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static long offset(void) {
  const char *path = getenv("LEVI_CLOCK_FILE");
  if (!path) return 0;
  long fd = syscall(SYS_openat, AT_FDCWD, path, O_RDONLY);
  if (fd < 0) return 0;
  char text[32];
  long n = syscall(SYS_read, fd, text, sizeof text), value = 0;
  syscall(SYS_close, fd);
  for (long i = 0; i < n; i++)
    if (text[i] >= '0' && text[i] <= '9') value = value * 10 + text[i] - '0';
  return n > 0 && text[0] == '-' ? -value : value;
}

int clock_gettime(clockid_t clock, struct timespec *t) {
  int result = syscall(SYS_clock_gettime, clock, t);
  if (!result && (clock == CLOCK_REALTIME || clock == CLOCK_REALTIME_COARSE)) t->tv_sec += offset();
  return result;
}

int gettimeofday(struct timeval *restrict t, void *restrict zone) {
  struct timespec now;
  clock_gettime(CLOCK_REALTIME, &now);
  t->tv_sec = now.tv_sec;
  t->tv_usec = now.tv_nsec / 1000;
  return 0;
}

time_t time(time_t *out) {
  struct timespec now;
  clock_gettime(CLOCK_REALTIME, &now);
  if (out) *out = now.tv_sec;
  return now.tv_sec;
}
