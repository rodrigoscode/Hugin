package discordinstall

import (
	"hugin/internal/branches"
	"os"
	"path/filepath"
)

func searchRoots() []string {
	var roots []string
	for _, env := range []string{"LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"} {
		if v := os.Getenv(env); v != "" {
			roots = append(roots, v)
		}
	}
	return roots
}

// FindInstalls returns one entry per branch found: the newest version, with
// any older versions attached for informational display.
//
// Only one entry per branch: an auto-update creates a brand new
// app-<version> folder, so a previous patch never survives one -- it just
// sits in a folder nobody launches any more.
func FindInstalls() []Install {
	var found []Install

	for _, branch := range branches.All {
		for _, root := range searchRoots() {
			base := filepath.Join(root, branch.Dir)
			if _, err := os.Stat(base); err != nil {
				continue
			}

			versions := versionsIn(base, branch)
			if len(versions) == 0 {
				continue
			}

			chosen := 0
			for i := range versions {
				versions[i].UpdateExecutable = filepath.Join(base, "Update.exe")
			}
			for i, v := range versions {
				if hasApp(v.Resources) {
					chosen = i
					break
				}
			}

			newest := versions[chosen]
			for i, v := range versions {
				if i != chosen {
					newest.OlderVersions = append(newest.OlderVersions, v)
				}
			}
			found = append(found, newest)
			break
		}
	}

	return found
}

func isInstallRunning(install Install) bool {
	return IsRunning(install.Branch.Executable)
}
