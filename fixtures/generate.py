#!/usr/bin/env python3
"""Writes the test projects in this folder, all made here (meshes, settings, thumbnails):

    python3 fixtures/generate.py

The same contents every time (fixed dates and order), so a run with no change to this script
leaves git with nothing to commit where Python's zlib is the one that wrote them (each zlib may
compress the same data to other bytes). `--check` writes nothing and says whether the projects
here hold what this script writes, entry by entry, whatever zlib compressed them: CI runs it on
every platform. Each project keeps what the tests read of it:

- cube.3mf          Snapmaker Orca: a 27 mm cube in a sub-model, 4 filaments, 21 settings.
                    Its .rels and plate name thumbnails it does not have (3 warnings), on
                    purpose: the health checks report them.
- cube_changed.3mf  cube.3mf with a `different_settings_to_system` (process, filament 1, printer).
- cube_v2.3mf       cube.3mf with another filament, a setting of its own, a plate name and an
                    empty second plate: to compare with cube.3mf.
- bambu_plate.3mf   Bambu Studio: a plate thumbnail (PNG), slice_info, and settings with a
                    multi-line G-code value (25 lines).
- geometry_only.3mf A mesh and an object name, no settings: a geometry-only 3MF.
- prusa_tetra.3mf   PrusaSlicer: a tetrahedron and its own config, which is not read.
"""

import json
import struct
import sys
import zipfile
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATE = (2026, 1, 1, 0, 0, 0)

CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="gcode" ContentType="text/x.gcode"/>
</Types>
"""

MODEL_REL = "http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"
THUMBNAIL_REL = "http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"


def write(name: str, entries: list[tuple[str, str | bytes]]) -> None:
    """A 3MF (zip) of `entries`, in order, each dated `DATE`."""
    with zipfile.ZipFile(HERE / name, "w", zipfile.ZIP_DEFLATED) as z:
        for entry, data in entries:
            info = zipfile.ZipInfo(entry, DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, data.encode() if isinstance(data, str) else data)


def rels(targets: list[tuple[str, str]]) -> str:
    lines = [f' <Relationship Target="{t}" Id="rel-{i}" Type="{kind}"/>' for i, (t, kind) in enumerate(targets, 1)]
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        + "\n".join(lines)
        + "\n</Relationships>\n"
    )


def metadata(app: str, version_key: str | None, extra: dict[str, str] | None = None) -> str:
    """The model's metadata: Application first, the format version, then empty fields as the
    slicers write them."""
    keys = {"Application": app, "Copyright": "", "CreationDate": "", "Description": "", "Designer": "",
            "License": "", "ModificationDate": "", "Origin": "", "Title": ""}
    if version_key:
        keys[version_key] = "1"
    keys.update(extra or {})
    first = [("Application", keys.pop("Application"))]
    return "\n".join(f' <metadata name="{k}">{v}</metadata>' for k, v in first + sorted(keys.items()))


def mesh(vertices: list[tuple[float, float, float]], triangles: list[tuple[int, int, int]]) -> str:
    vs = "\n".join(f'     <vertex x="{x:g}" y="{y:g}" z="{z:g}"/>' for x, y, z in vertices)
    ts = "\n".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in triangles)
    return f"   <mesh>\n    <vertices>\n{vs}\n    </vertices>\n    <triangles>\n{ts}\n    </triangles>\n   </mesh>"


def box(sx: float, sy: float, sz: float) -> tuple[list, list]:
    """A box centred on the origin: 8 vertices, 12 triangles facing out."""
    x, y, z = sx / 2, sy / 2, sz / 2
    v = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    t = [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4),
         (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]
    return v, t


def cylinder(radius: float, height: float, sides: int) -> tuple[list, list]:
    """A closed cylinder standing on z = 0: a ring of `sides` at each end and the two centres."""
    import math
    ring = [(radius * math.cos(2 * math.pi * i / sides), radius * math.sin(2 * math.pi * i / sides)) for i in range(sides)]
    v = [(round(x, 4), round(y, 4), 0.0) for x, y in ring] + [(round(x, 4), round(y, 4), height) for x, y in ring]
    bottom, top = len(v), len(v) + 1
    v += [(0.0, 0.0, 0.0), (0.0, 0.0, height)]
    t = []
    for i in range(sides):
        j = (i + 1) % sides
        t += [(i, j, sides + j), (i, sides + j, sides + i), (bottom, j, i), (top, sides + i, sides + j)]
    return v, t


def png(width: int, height: int, pixel) -> bytes:
    """An RGBA PNG whose pixel at (x, y) is `pixel(x, y)`."""
    raw = b"".join(b"\x00" + b"".join(bytes(pixel(x, y)) for x in range(width)) for y in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", stored_zlib(raw)) + chunk(b"IEND", b"")


def stored_zlib(data: bytes) -> bytes:
    """`data` as a zlib stream of stored (uncompressed) deflate blocks: the same bytes from any zlib,
    unlike `zlib.compress`. The 3MF's own deflate compresses it anyway."""
    out = bytearray(b"\x78\x01")
    for at in range(0, len(data), 65535):
        block = data[at : at + 65535]
        last = 1 if at + 65535 >= len(data) else 0
        out += struct.pack("<BHH", last, len(block), len(block) ^ 0xFFFF) + block
    return bytes(out + struct.pack(">I", zlib.adler32(data)))


def plate_png(color: tuple[int, int, int]) -> bytes:
    """A plate's picture: a disc of `color`, shaded towards its edge, on transparency."""
    size = 64

    def pixel(x, y):
        dx, dy = x - size / 2 + 0.5, y - size / 2 + 0.5
        d = (dx * dx + dy * dy) ** 0.5 / (size / 2 - 6)
        if d > 1:
            return (0, 0, 0, 0)
        shade = 1 - 0.35 * d
        return (int(color[0] * shade), int(color[1] * shade), int(color[2] * shade), 255)

    return png(size, size, pixel)


def settings_json(settings: dict, indent: int) -> str:
    return json.dumps(settings, indent=indent, ensure_ascii=False) + "\n"


# ---------------------------------------------------------------- Snapmaker Orca: the cube

COLORS = ["#008CB3", "#AC4A74", "#CBAC00", "#F5F4F2"]

CUBE_SETTINGS = {
    "dithering_local_z_direct_multicolor": "1",
    "dithering_local_z_infill": "1",
    "dithering_local_z_mode": "1",
    "dithering_local_z_whole_objects": "1",
    "enable_prime_tower": "1",
    "filament_colour": COLORS,
    "filament_diameter": ["1.75"] * 4,
    "initial_layer_print_height": "0.25",
    "layer_height": "0.2",
    "line_width": "0.42",
    "mixed_color_layer_height_a": "0",
    "mixed_color_layer_height_b": "0",
    "mixed_filament_definitions": "1,2,0,1,50,0,g,w,m2,z0,xa0,xb0,d1,o0,u1,cm0;1,3,1,1,30,0,g,w,m2,z0,xa0,xb0,d0,o0,u2,cm0",
    "mixed_filament_height_lower_bound": "0.04",
    "mixed_filament_height_upper_bound": "0.16",
    "nozzle_diameter": ["0.4"] * 4,
    "outer_wall_line_width": "0.42",
    "solid_infill_filament": "1",
    "sparse_infill_filament": "1",
    "wall_filament": "1",
    "wall_loops": "2",
}


def cube_entries(*, settings: dict, extruder: str = "0", object_settings: str = "",
                 plate_name: str = "", second_plate: bool = False, indent: int = 2) -> list:
    vertices, triangles = box(27, 27, 27)
    sub_model = f"""<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">
 <metadata name="Snapmaker_Orca:3mfVersion">1</metadata>
 <resources>
  <object id="1" p:UUID="00010000-0000-4000-8000-000000000001" type="model">
{mesh(vertices, triangles)}
  </object>
 </resources>
 <build/>
</model>
"""
    model = f"""<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">
{metadata("Snapmaker_Orca-2.4.0", "Snapmaker_Orca:3mfVersion", {"DesignerCover": "", "DesignerUserId": ""})}
 <resources>
  <object id="2" p:UUID="00000001-0000-4000-8000-000000000002" type="model">
   <components>
    <component p:path="/3D/Objects/Cube_1.model" objectid="1" p:UUID="00010000-0000-4000-8000-000000000003" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
   </components>
  </object>
 </resources>
 <build p:UUID="00000000-0000-4000-8000-000000000004">
  <item objectid="2" p:UUID="00000002-0000-4000-8000-000000000005" transform="1 0 0 0 1 0 0 0 1 135.5 136 13.5" printable="1"/>
 </build>
</model>
"""
    own = f'\n    <metadata key="layer_height" value="{object_settings}"/>' if object_settings else ""
    second = """
  <plate>
    <metadata key="plater_id" value="2"/>
    <metadata key="plater_name" value=""/>
    <metadata key="locked" value="false"/>
  </plate>""" if second_plate else ""
    model_settings = f"""<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="name" value="Cube"/>
    <metadata key="extruder" value="{extruder}"/>{own}
    <part id="1" subtype="normal_part">
      <metadata key="name" value="Cube"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <mesh_stat edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value="{plate_name}"/>
    <metadata key="locked" value="false"/>
    <metadata key="filament_map_mode" value="Auto For Flush"/>
    <metadata key="filament_maps" value="1 1 1 1"/>
    <metadata key="thumbnail_file" value="Metadata/plate_1.png"/>
    <metadata key="thumbnail_no_light_file" value="Metadata/plate_no_light_1.png"/>
    <metadata key="top_file" value="Metadata/top_1.png"/>
    <metadata key="pick_file" value="Metadata/pick_1.png"/>
    <model_instance>
      <metadata key="object_id" value="2"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="55"/>
    </model_instance>
  </plate>{second}
  <assemble>
   <assemble_item object_id="2" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 13.5" offset="0 0 0" />
  </assemble>
</config>
"""
    # The thumbnails named here and in the plate are left out on purpose (see the docstring).
    return [
        ("[Content_Types].xml", CONTENT_TYPES),
        ("3D/3dmodel.model", model),
        ("3D/_rels/3dmodel.model.rels", rels([("/3D/Objects/Cube_1.model", MODEL_REL)])),
        ("3D/Objects/Cube_1.model", sub_model),
        ("Metadata/project_settings.config", settings_json(settings, indent)),
        ("Metadata/model_settings.config", model_settings),
        ("_rels/.rels", rels([
            ("/3D/3dmodel.model", MODEL_REL),
            ("/Metadata/plate_1.png", THUMBNAIL_REL),
            ("/Metadata/plate_1.png", "http://schemas.snapmaker.com/package/2026/cover-thumbnail-middle"),
            ("/Metadata/plate_1_small.png", "http://schemas.snapmaker.com/package/2026/cover-thumbnail-small"),
        ])),
    ]


# ---------------------------------------------------------------- Bambu Studio: a plate with a thumbnail

LAYER_CHANGE_GCODE = "\n".join([
    "; layer {layer_num+1} of [total_layer_count]",
    "M622.1 S1",
    "M1002 judge_flag timelapse_record_flag",
    "M622 J1",
    "{if timelapse_type == 0}",
    "M971 S11 C10 O0",
    "{elsif timelapse_type == 1}",
    "G92 E0",
    "G1 E-[retraction_length] F1800",
    "G17",
    "G2 Z{layer_z + 0.4} I0.86 J0.86 P1 F20000",
    "G1 X0 Y{first_layer_center_no_wipe_tower[1]} F18000",
    "G1 X-13.0 F3000",
    "G17",
    "G2 Z{layer_z} I0.86 J0.86 P1 F20000",
    "M400 P300",
    "M971 S11 C11 O0",
    "G92 E0",
    "G1 E[retraction_length] F300",
    "G1 X0 F18000",
    "{endif}",
    "M623",
    "; update the layer progress",
    "M73 L{layer_num+1}",
    "M991 S0 P{layer_num}",
])

BAMBU_SETTINGS = {
    "bed_temperature": ["55"],
    "brim_type": "auto_brim",
    "default_acceleration": "10000",
    "enable_support": "0",
    "filament_colour": ["#00AE42"],
    "filament_diameter": ["1.75"],
    "filament_settings_id": ["Generic PLA @BBL A1M"],
    "filament_type": ["PLA"],
    "initial_layer_print_height": "0.2",
    "inner_wall_speed": "300",
    "layer_change_gcode": LAYER_CHANGE_GCODE,
    "layer_height": "0.2",
    "machine_end_gcode": ";===== machine: A1 mini =====\nM400\nG92 E0\nG1 E-0.8 F1800\nM104 S0\nM140 S0\nM84",
    "nozzle_diameter": ["0.4"],
    "nozzle_temperature": ["220"],
    "outer_wall_speed": "200",
    "print_settings_id": "0.20mm Standard @BBL A1M",
    "printer_model": "Bambu Lab A1 mini",
    "printer_settings_id": "Bambu Lab A1 mini 0.4 nozzle",
    "sparse_infill_density": "15%",
    "sparse_infill_pattern": "grid",
    "travel_speed": "700",
    "wall_loops": "2",
}


def bambu_entries() -> list:
    vertices, triangles = cylinder(10, 5, 24)
    model = f"""<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">
{metadata("BambuStudio-01.07.03.04", "BambuStudio:3mfVersion", {"DesignerCover": "", "DesignerUserId": ""})}
 <resources>
  <object id="2" p:UUID="00000001-0000-4000-8000-000000000012" type="model">
   <components>
    <component p:path="/3D/Objects/Disc_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
   </components>
  </object>
 </resources>
 <build p:UUID="00000000-0000-4000-8000-000000000014">
  <item objectid="2" p:UUID="00000002-0000-4000-8000-000000000015" transform="1 0 0 0 1 0 0 0 1 90 90 0" printable="1"/>
 </build>
</model>
"""
    sub_model = f"""<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">
 <resources>
  <object id="1" type="model">
{mesh(vertices, triangles)}
  </object>
 </resources>
 <build/>
</model>
"""
    model_settings = """<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="name" value="Disc"/>
    <metadata key="extruder" value="1"/>
    <part id="1" subtype="normal_part">
      <metadata key="name" value="Disc"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <mesh_stat edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value=""/>
    <metadata key="locked" value="false"/>
    <metadata key="thumbnail_file" value="Metadata/plate_1.png"/>
    <metadata key="top_file" value="Metadata/top_1.png"/>
    <metadata key="pick_file" value="Metadata/pick_1.png"/>
    <model_instance>
      <metadata key="object_id" value="2"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="40"/>
    </model_instance>
  </plate>
  <assemble>
   <assemble_item object_id="2" instance_id="0" transform="1 0 0 0 1 0 0 0 1 90 90 0" offset="0 0 0" />
  </assemble>
</config>
"""
    slice_info = """<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header>
    <header_item key="X-BBL-Client-Type" value="slicer"/>
    <header_item key="X-BBL-Client-Version" value="01.07.03.04"/>
  </header>
</config>
"""
    green = (0, 174, 66)
    return [
        ("[Content_Types].xml", CONTENT_TYPES),
        ("Metadata/plate_1.png", plate_png(green)),
        ("Metadata/top_1.png", plate_png((120, 120, 120))),
        ("Metadata/pick_1.png", plate_png((255, 0, 0))),
        ("3D/3dmodel.model", model),
        ("3D/_rels/3dmodel.model.rels", rels([("/3D/Objects/Disc_1.model", MODEL_REL)])),
        ("3D/Objects/Disc_1.model", sub_model),
        ("Metadata/project_settings.config", settings_json(BAMBU_SETTINGS, 4)),
        ("Metadata/model_settings.config", model_settings),
        ("Metadata/slice_info.config", slice_info),
        ("_rels/.rels", rels([("/3D/3dmodel.model", MODEL_REL), ("/Metadata/plate_1.png", THUMBNAIL_REL)])),
    ]


# ---------------------------------------------------------------- geometry only, and PrusaSlicer

def geometry_only_entries() -> list:
    vertices, triangles = cylinder(8, 20, 48)
    model = f"""<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">
{metadata("BambuStudio-2.1.0", "BambuStudio:3mfVersion")}
 <resources>
  <object id="1" type="model">
{mesh(vertices, triangles)}
  </object>
  <object id="2" type="model">
   <components>
    <component objectid="1"/>
   </components>
  </object>
 </resources>
 <build>
  <item objectid="2" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/>
 </build>
</model>
"""
    model_settings = """<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="name" value="Peg"/>
  </object>
</config>
"""
    return [
        ("[Content_Types].xml", CONTENT_TYPES),
        ("3D/3dmodel.model", model),
        ("Metadata/model_settings.config", model_settings),
        ("_rels/.rels", rels([("/3D/3dmodel.model", MODEL_REL)])),
    ]


def prusa_entries() -> list:
    model = """<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06" slic3rpe:Version3mf="1">
 <metadata name="Application">PrusaSlicer-2.8.1</metadata>
 <metadata name="Title">Tetrahedron</metadata>
 <resources>
  <object id="1" type="model">
   <mesh>
    <vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/></vertices>
    <triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="0" v2="3" v3="2"/></triangles>
   </mesh>
  </object>
 </resources>
 <build><item objectid="1"/></build>
</model>
"""
    config = "; generated by PrusaSlicer 2.8.1\n; layer_height = 0.2\n; perimeters = 2\n; fill_density = 15%\n"
    content_types = """<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>
"""
    return [
        ("[Content_Types].xml", content_types),
        ("_rels/.rels", rels([("/3D/3dmodel.model", MODEL_REL)])),
        ("3D/3dmodel.model", model),
        ("Metadata/Slic3r_PE.config", config),
    ]


def projects() -> dict[str, list[tuple[str, str | bytes]]]:
    """Every test project's entries, by its file name."""
    changed = dict(CUBE_SETTINGS)
    # Snapmaker Orca writes it last, its items: process, filaments 1–4, printer.
    changed["different_settings_to_system"] = ["layer_height;wall_loops", "filament_diameter", "", "", "", "nozzle_diameter"]
    return {
        "cube.3mf": cube_entries(settings=CUBE_SETTINGS),
        "cube_changed.3mf": cube_entries(settings=changed, indent=4),
        "cube_v2.3mf": cube_entries(
            settings=CUBE_SETTINGS, extruder="2", object_settings="0.28", plate_name="Main", second_plate=True
        ),
        "bambu_plate.3mf": bambu_entries(),
        "geometry_only.3mf": geometry_only_entries(),
        "prusa_tetra.3mf": prusa_entries(),
    }


def check() -> list[str]:
    """What differs between the projects here and what this script writes: their entries' names,
    order and contents (uncompressed), not their compressed bytes."""
    problems = []
    for name, entries in projects().items():
        try:
            with zipfile.ZipFile(HERE / name) as z:
                have = [(i.filename, z.read(i)) for i in z.infolist()]
        except (OSError, zipfile.BadZipFile) as e:
            problems.append(f"{name}: cannot read it ({e})")
            continue
        want = [(entry, data.encode() if isinstance(data, str) else data) for entry, data in entries]
        if [n for n, _ in have] != [n for n, _ in want]:
            problems.append(f"{name}: entries {[n for n, _ in have]}, expected {[n for n, _ in want]}")
            continue
        problems += [f"{name}: {entry} differs" for (entry, a), (_, b) in zip(have, want) if a != b]
    return problems


def main() -> None:
    if sys.argv[1:] == ["--check"]:
        problems = check()
        for problem in problems:
            print(problem, file=sys.stderr)
        if problems:
            sys.exit("the fixtures are not what fixtures/generate.py writes: run it and commit them")
        print("the fixtures are what fixtures/generate.py writes")
        return
    for name, entries in projects().items():
        write(name, entries)


if __name__ == "__main__":
    main()
