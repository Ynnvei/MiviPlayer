"""Export a clean, buildable MiviPlayer source distribution."""
from pathlib import Path
import runpy

runpy.run_path(str(Path(__file__).with_name("export-clean-project.py")), run_name="__main__")
