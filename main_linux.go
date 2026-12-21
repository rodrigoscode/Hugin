package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	"hugin/internal/cli"
	"hugin/internal/discordinstall"
	"hugin/internal/injector"
	"hugin/internal/version"
)

func runLinux(args []string) int {
	if len(args) == 0 {
		args = []string{"install"}
	}
	if args[0] == "-h" || args[0] == "--help" || args[0] == "help" {
		fmt.Println("Usage: hugin [install|uninstall|doctor] [--discord-dir PATH] [--no-kill] [--no-launch]")
		return 0
	}
	if strings.HasPrefix(args[0], "-") {
		args = append([]string{"install"}, args...)
	}
	command := args[0]
	flags := flag.NewFlagSet(command, flag.ContinueOnError)
	dir := flags.String("discord-dir", "", "Discord application directory containing the executable and resources")
	noKill := flags.Bool("no-kill", false, "require Discord to be closed before changing its files")
	noLaunch := flags.Bool("no-launch", false, "leave Discord closed after changing its files")
	if err := flags.Parse(args[1:]); err == flag.ErrHelp {
		return 0
	} else if err != nil {
		return 2
	}
	if flags.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "Unexpected arguments. See hugin --help.")
		return 2
	}

	var err error
	switch command {
	case "doctor":
		if *dir == "" {
			return cli.RunDoctor()
		}
		var install discordinstall.Install
		install, err = discordinstall.StableAt(*dir)
		if err == nil {
			return cli.DoctorInstalls([]discordinstall.Install{install})
		}
	case "install":
		payload := loadPayload()
		err = cli.RunLinuxPatch(*dir, &payload, injector.InstallOptions{
			Version: version.Version,
			Sounds:  loadSounds(),
			Fonts:   loadFonts(),
		}, *noKill, *noLaunch)
	case "uninstall":
		err = cli.RunLinuxPatch(*dir, nil, injector.InstallOptions{}, *noKill, *noLaunch)
	default:
		fmt.Fprintln(os.Stderr, "Unknown command. See hugin --help.")
		return 2
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return 0
}

func main() {
	os.Exit(runLinux(os.Args[1:]))
}
