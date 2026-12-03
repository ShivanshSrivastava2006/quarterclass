"""Make the public package importable from both its root and the checkout root."""
from __future__ import annotations

import sys
from pathlib import Path

PUBLIC_ROOT = Path(__file__).resolve().parents[1]
if str(PUBLIC_ROOT) not in sys.path:
    sys.path.insert(0, str(PUBLIC_ROOT))
