"""List the functions in vulkan-1.dll to create its import library without installing the SDK."""

import re
import subprocess
import sys

exports = subprocess.run(
    ["dumpbin", "/exports", sys.argv[1]], capture_output=True, text=True, check=True
).stdout
names = re.findall(r"^\s+\d+\s+[0-9A-F]+\s+[0-9A-F]{8}\s+(vk\w+)", exports, re.MULTILINE)
if len(names) < 100:
    sys.exit(f"only {len(names)} Vulkan functions were found")
with open(sys.argv[2], "w") as out:
    out.write("LIBRARY vulkan-1\nEXPORTS\n" + "\n".join(names) + "\n")
