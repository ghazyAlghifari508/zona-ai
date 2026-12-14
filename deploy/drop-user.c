#include <grp.h>
#include <pwd.h>
#include <stdio.h>
#include <sys/prctl.h>
#include <unistd.h>

int main(int argc, char **argv) {
  if (argc < 3) {
    fprintf(stderr, "usage: drop-user <user> <command> [args...]\n");
    return 2;
  }
  struct passwd *pw = getpwnam(argv[1]);
  if (pw == NULL) {
    fprintf(stderr, "drop-user: unknown user %s\n", argv[1]);
    return 1;
  }
  prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
  setgroups(1, &pw->pw_gid);
  if (setgid(pw->pw_gid) != 0) {
    perror("drop-user: setgid");
    return 1;
  }
  if (setuid(pw->pw_uid) != 0) {
    perror("drop-user: setuid");
    return 1;
  }
  execvp(argv[2], &argv[2]);
  perror("drop-user: execvp");
  return 127;
}
