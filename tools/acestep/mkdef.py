"""Lista las funciones de vulkan-1.dll para crear su biblioteca de enlace sin instalar el SDK."""

import re
import subprocess
import sys

exports = subprocess.run(
    ["dumpbin", "/exports", sys.argv[1]], capture_output=True, text=True, check=True
).stdout
names = re.findall(r"^\s+\d+\s+[0-9A-F]+\s+[0-9A-F]{8}\s+(vk\w+)", exports, re.MULTILINE)
if len(names) < 100:
    sys.exit(f"solo se han encontrado {len(names)} funciones de Vulkan")
with open(sys.argv[2], "w") as out:
    out.write("LIBRARY vulkan-1\nEXPORTS\n" + "\n".join(names) + "\n")
