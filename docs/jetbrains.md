# JetBrains tools in Long Angle

## IntelliJ IDEA 2025.3 (Python plugin)

The repository is an IDEA project (`.idea/`).

- `longangle.iml` marks `pipeline/` as sources and `tests/` as tests.
- It excludes `.cache/` and `web/data/`, so the licensed GRID cache is never indexed and cannot be committed by accident.
- `misc.xml` binds the module to the project's Python interpreter.
- The shared inspection profile is `.idea/inspectionProfiles/Project_Default.xml`, so everyone who opens the project runs the same checks.

## Command-line formatter

IDEA's formatter ran from the command line over the pipeline, the Python tests and the page. Log: `intellij-format-run.txt`.

```
Formatting pipeline/extract.py...OK
Formatting pipeline/build.py...OK
Formatting tests/test_build.py...OK
Formatting tests/test_logic.mjs...Skipped, not supported.
Formatting web/index.html...OK
5 file(s) scanned.
4 file(s) formatted.
```

The free IDEA mode does not format JavaScript, so we do not claim IDEA formatted `web/*.js`.

## Command-line inspections (`inspect.bat`, project profile, `pipeline/`)

### First run

| Inspection | Where | Finding |
|---|---|---|
| Inconsistent returns | `build.py` | a function returned only inside a `with` block |
| Shadowing names | `build.py` | a nested helper's argument shadowed a module-level `name` |
| Interpreter | `extract.py`, `build.py` | no Python interpreter configured for the module |
| Unresolved references | `extract.py` | standard-library imports unresolved (a side effect of the missing interpreter) |

### What we changed

- The function now returns on every path.
- The nested helper's argument was renamed.
- The module was bound to the project interpreter in `.idea/misc.xml`.

### Second run

| Inspection | Result |
|---|---|
| Inconsistent returns, shadowing, interpreter | none |
| Unused imports | `build.py`: `import math` was no longer used. Removed. |
| Unresolved references | `zstandard` only: the IDE's own interpreter does not have it installed. The project declares it in `requirements.txt`. |
| Spelling / style | game words (`VALORANT`, `Odin`, `Marshal`) only. Left as they are. |

## Tests

```
node --test tests/test_logic.mjs   # 7 pass
python -m pytest tests             # 5 pass
```
