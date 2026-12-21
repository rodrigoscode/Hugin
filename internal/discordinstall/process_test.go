//go:build windows

package discordinstall

import (
	"path/filepath"
	"testing"

	"hugin/internal/branches"
)

func TestLaunchCheckedReportsMissingDiscord(t *testing.T) {
	root := t.TempDir()
	install := Install{Branch: branches.All[0], AppDirectory: root, UpdateExecutable: filepath.Join(root, "Update.exe")}
	if err := LaunchChecked(install); err == nil {
		t.Fatal("missing Discord executable was reported as a successful restart")
	}
}
