# Thin aliases. Without make: python scripts/sm.py <target>
PY ?= $(shell command -v python3 || command -v python)

.PHONY: bootstrap dev seed demo test reset-demo stop status

bootstrap:
	$(PY) scripts/sm.py bootstrap

dev:
	$(PY) scripts/sm.py dev

seed:
	$(PY) scripts/sm.py seed

demo:
	$(PY) scripts/sm.py demo

test:
	$(PY) scripts/sm.py test

reset-demo:
	$(PY) scripts/sm.py reset-demo

stop:
	$(PY) scripts/sm.py stop

status:
	$(PY) scripts/sm.py status
