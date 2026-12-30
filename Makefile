NSH ?= $(if $(wildcard .local/nsh/nsh/bin/nsh),.local/nsh/nsh/bin/nsh,nsh)
export CARGO_PROFILE_DEV_DEBUG ?= 0
NATIVE := ext/noxus-native/Cargo.toml
TARGET ?= macos

# NSH reads CARGO when building hosts. Also cover tools that invoke cargo by name.
CARGO_VERSION := 0.103.0-6
LOCAL_CARGO := .local/huacnlee-cargo/$(CARGO_VERSION)/bin/cargo
export CARGO := $(CURDIR)/$(LOCAL_CARGO)
export PATH := $(shell dirname "$(CARGO)"):$(PATH)
export CARGO_FORK_AUTO_UPDATE := 0

# The fork writes executables into each generated workspace's own target/.
# Point NSH there first, even if a previous system Cargo left binaries in ./target.
NSH_ACTION = $(if $(filter nsh,$@),$(firstword $(ARGS)),$@)
NSH_WORKSPACE = $(if $(filter check build package,$(NSH_ACTION)),rust-describe,rust)
NSH_CMD = CARGO_TARGET_DIR="$(CURDIR)/.nsh/$(NSH_WORKSPACE)/target" "$(NSH)"

COMMANDS := run build package check test test-macos test-audio test-catalog perf-window perf-window-live cargo nsh
.PHONY: $(COMMANDS) test-offscreen
run:
	$(NSH_CMD) run
build:
	$(NSH_CMD) build --release -o build/bundle
package:
	$(NSH_CMD) package --target $(TARGET) -o build/$(TARGET)

ifeq ($(origin CARGO),file)
$(COMMANDS): | $(LOCAL_CARGO)
$(LOCAL_CARGO): scripts/install-cargo.sh scripts/cargo.sha256
	sh scripts/install-cargo.sh $(CARGO_VERSION) "$@"
endif
cargo:
	"$(CARGO)" $(ARGS)
nsh:
	$(NSH_CMD) $(ARGS)

check:
	$(NSH_CMD) check
	"$(CARGO)" fmt --manifest-path $(NATIVE) --check
test:
	"$(CARGO)" test --manifest-path $(NATIVE) --locked
	$(NSH_CMD) test App.test.tsx
	$(NSH_CMD) test Startup.test.tsx
	$(NSH_CMD) test Account.test.tsx
	$(NSH_CMD) test Switcher.test.tsx
	$(NSH_CMD) test Profile.test.tsx
	$(NSH_CMD) test Playlists.test.tsx
	$(NSH_CMD) test Collection.test.tsx
	$(NSH_CMD) test Appearance.test.tsx
	$(NSH_CMD) test DesktopLyrics.test.tsx
	$(NSH_CMD) test SystemSettings.test.tsx
	$(NSH_CMD) test Plugins.test.tsx PluginRegistry.test.ts PluginRemote.test.tsx
	$(NSH_CMD) test Range.test.tsx
	$(NSH_CMD) test Reorder.test.tsx
	$(NSH_CMD) test WindowPerf.test.tsx
test test-audio test-offscreen: export NOXUS_TEST_ROOT := $(CURDIR)/.local/headless
test-offscreen: check test test-audio
test-macos:
	$(NSH_CMD) test App.test.tsx --target macos
perf-window: export NOXUS_TEST_ROOT := $(CURDIR)/.local/perf/data
perf-window:
	@mkdir -p .local/perf
	@NSH_VERBOSE=1 $(NSH_CMD) test WindowPerf.test.tsx --filter 窗口连续缩放 --target macos --headless --fps >.local/perf/window.log 2>&1 || { tail -40 .local/perf/window.log; exit 1; }
	@python3 scripts/window-perf.py .local/perf/window.log
perf-window-live: export NOXUS_TEST_ROOT := $(CURDIR)/.local/perf/live
perf-window-live:
	@mkdir -p .local/perf
	@printf "%s\n" "await app.waitFor('bench-done', {timeout:55000})" | NSH_VERBOSE=1 $(NSH_CMD) test tests/WindowLive.tsx --target macos --headless --fps >.local/perf/live.log 2>&1 || { tail -40 .local/perf/live.log; exit 1; }
	@python3 scripts/window-perf.py .local/perf/live.log
test-audio:
	"$(CARGO)" test --manifest-path $(NATIVE) --locked silent_transport -- --ignored
	$(NSH_CMD) test LyricScroll.test.tsx
	$(NSH_CMD) test Playback.test.tsx
test-catalog:
	"$(CARGO)" test --manifest-path $(NATIVE) --locked live_catalog -- --ignored --nocapture

# Read-only review of upstream changes since the Rust import. The app builds
# without a checkout of Next and this target never changes either repository.
NEXT ?= ../EchoMusicNext
.PHONY: next-diff
next-diff:
	@git -C "$(NEXT)" log --oneline "$$(cat ext/echo/REVISION)..HEAD"
	@git -C "$(NEXT)" diff --stat "$$(cat ext/echo/REVISION)" HEAD -- CHANGELOG.md modules/EchoMusic services crates/echo-api crates/echo-audio crates/echo-opencc crates/echo-log

.PHONY: test-menu-lyrics
test-menu-lyrics:
	@mkdir -p .local/system
	@set -e; work=$$(mktemp -d); trap 'rm "$$work/menu"; rmdir "$$work"' EXIT; \
	clang -fobjc-arc -fblocks tests/MenuBarLyricTest.m -framework AppKit -framework CoreText \
	-framework CoreGraphics -framework QuartzCore -o "$$work/menu"; "$$work/menu" .local/system

.PHONY: next-frames
next-frames:
	@python3 scripts/lyric-frames.py "$(NEXT)"

.PHONY: next-audit
next-audit:
	@python3 scripts/next-audit.py "$(NEXT)"

.PHONY: plugin plugin-kit test-plugin
PLUGIN ?= tests/plugins/now-playing
plugin:
	python3 scripts/plugin.py "$(PLUGIN)" $(ARGS)
plugin-kit:
	python3 scripts/plugin.py tests/plugins/now-playing
	python3 scripts/plugin-kit.py
test-plugin: export NOXUS_TEST_ROOT := $(CURDIR)/.local/plugin-tests
test-plugin: | $(LOCAL_CARGO)
	"$(CARGO)" test --manifest-path $(NATIVE) --locked plugins::
	$(NSH_CMD) test -j 1 Plugins.test.tsx PluginRegistry.test.ts PluginRemote.test.tsx
	python3 tests/plugins/package-smoke.py

NOXUS_PLUGINS ?= ../NoxusPlugins
.PHONY: test-ports
test-ports: | $(LOCAL_CARGO)
	python3 tests/plugins/ports.py "$(NOXUS_PLUGINS)"
