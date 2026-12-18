NSH ?= $(if $(wildcard .local/nsh/nsh/bin/nsh),.local/nsh/nsh/bin/nsh,nsh)
export CARGO_PROFILE_DEV_DEBUG ?= 0
NATIVE := ext/noxus-native/Cargo.toml

.PHONY: run check test test-macos test-audio test-catalog
run:
	$(NSH) run
check:
	$(NSH) check
	cargo fmt --manifest-path $(NATIVE) --check
test:
	cargo test --manifest-path $(NATIVE) --locked
	$(NSH) test App.test.tsx
	$(NSH) test Reorder.test.tsx
test-macos:
	$(NSH) test App.test.tsx --target macos
test-audio:
	cargo test --manifest-path $(NATIVE) --locked silent_transport -- --ignored
	$(NSH) test Playback.test.tsx --target macos
test-catalog:
	cargo test --manifest-path $(NATIVE) --locked live_catalog -- --ignored --nocapture
