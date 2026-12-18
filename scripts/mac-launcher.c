// Contents/MacOS/festquiz in Festquiz.app: starts festquiz-server beside it, fully detached,
// and exits at once. A server that stayed the app's own process would count as "running" to
// LaunchServices, and a second double-click would then fail (-600) instead of opening the
// browser. A compiled (universal) launcher, unlike a shell script, has an architecture
// LaunchServices can read, so it never asks for Rosetta on its own account.
//
// The server inherits the environment (FESTQUIZ_PORT etc.), reads /dev/null and appends its
// output to ~/Library/Logs/Festquiz.log (Console.app shows it).
//
// Built by scripts/build-sea.mjs:
//   cc -arch arm64 -arch x86_64 -O2 -mmacosx-version-min=13.5 -o festquiz mac-launcher.c
#include <errno.h>
#include <fcntl.h>
#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <pwd.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

extern char **environ;

static int open_log(void) {
	const char *home = getenv("HOME");
	if (!home || !*home) {
		struct passwd *pw = getpwuid(getuid());
		home = pw ? pw->pw_dir : NULL;
	}
	if (home) {
		char path[PATH_MAX];
		// Like mkdir -p; EEXIST is fine, a real failure shows up as open() failing.
		snprintf(path, sizeof path, "%s/Library", home);
		mkdir(path, 0700);
		snprintf(path, sizeof path, "%s/Library/Logs", home);
		mkdir(path, 0755);
		snprintf(path, sizeof path, "%s/Library/Logs/Festquiz.log", home);
		int fd = open(path, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC, 0644);
		if (fd >= 0) return fd;
	}
	return open("/dev/null", O_WRONLY | O_CLOEXEC);
}

int main(void) {
	char raw[PATH_MAX];
	uint32_t size = sizeof raw;
	char self[PATH_MAX];
	if (_NSGetExecutablePath(raw, &size) != 0 || !realpath(raw, self)) {
		fprintf(stderr, "festquiz: cannot find its own path\n");
		return 1;
	}
	char server[PATH_MAX];
	snprintf(server, sizeof server, "%s/festquiz-server", dirname(self));

	int log = open_log();
	posix_spawn_file_actions_t files;
	posix_spawn_file_actions_init(&files);
	posix_spawn_file_actions_addopen(&files, STDIN_FILENO, "/dev/null", O_RDONLY, 0);
	if (log >= 0) {
		posix_spawn_file_actions_adddup2(&files, log, STDOUT_FILENO);
		posix_spawn_file_actions_adddup2(&files, log, STDERR_FILENO);
	}
	posix_spawnattr_t attr;
	posix_spawnattr_init(&attr);
	posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETSID); // own session: no terminal, no SIGHUP

	char *argv[] = {server, NULL};
	pid_t pid;
	int err = posix_spawn(&pid, server, &files, &attr, argv, environ);
	if (err != 0) {
		dprintf(log >= 0 ? log : STDERR_FILENO, "festquiz: cannot start %s: %s\n", server,
		        strerror(err));
		return 1;
	}
	return 0; // the server is reparented to launchd and keeps running
}
