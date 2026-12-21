// Package cli implements the four commands (install, uninstall, status,
// help) on top of internal/discordinstall and internal/injector.
package cli

import (
	"fmt"

	"hugin/internal/discordinstall"
	"hugin/internal/injector"
)

type describedInstall struct {
	Install discordinstall.Install
	Status  injector.Status
	Line    string
}

func describe(install discordinstall.Install) describedInstall {
	status := injector.Inspect(install)
	label := fmt.Sprintf("%s %s", install.Branch.Label, install.VersionText)

	var wording string
	switch status.State {
	case injector.StateClean:
		wording = "clean (not patched)"
	case injector.StateOurs:
		v := "?"
		if status.MarkerData != nil {
			v = status.MarkerData.Version
		}
		wording = fmt.Sprintf("patched by us, v%s", v)
	case injector.StateForeign:
		wording = "patched by ANOTHER mod"
	case injector.StateBroken:
		wording = fmt.Sprintf("broken: %s", status.Reason)
	case injector.StateMissing:
		wording = "no app.asar"
	}

	return describedInstall{Install: install, Status: status, Line: fmt.Sprintf("%s -- %s", label, wording)}
}
