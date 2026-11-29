"""Create the editable Penlili scene and skinned glTF asset with Blender 4.3+."""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

TAU = math.tau
OUT = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("assets/penlili")
OUT.mkdir(parents=True, exist_ok=True)
MOBILE = "--mobile" in sys.argv
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)

def rgb(hex_color):
    def linear(channel):
        return channel / 12.92 if channel < .04045 else ((channel + .055) / 1.055) ** 2.4
    return tuple(linear(int(hex_color[i:i+2], 16) / 255) for i in (0, 2, 4))

def material(name, color, rough=.48, metal=0, emission=0, subsurface=0):
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    r, g, b = rgb(color)
    bsdf = result.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (r, g, b, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Emission Color"].default_value = (r, g, b, 1)
    bsdf.inputs["Emission Strength"].default_value = emission
    bsdf.inputs["Subsurface Weight"].default_value = subsurface
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, .42, .25)
    bsdf.inputs["Subsurface Scale"].default_value = .11
    result.diffuse_color = (r, g, b, 1)
    return result

skin = material("Skin · peach porcelain", "FFD9C9", .45, subsurface=.16)
skin_tint = material("Ear cartilage", "EEA394", .59, subsurface=.12)
skin_edge = material("Eyelid · rose", "D98979", .54)
brow = material("Brow · warm ivory", "F9E8DE", .49)
mouth = material("Mouth · rosewood", "71383F", .62)
tongue = material("Tongue", "F5888B", .51, subsurface=.12)
lip = material("Cheek flush", "F6AA9B", .55, subsurface=.15)
ivory = material("Eye whites", "FFEEE6", .26)
iris = material("Vector iris · enamel", "FFFFFF", .29, emission=.24)
iris.node_tree.nodes.get("Principled BSDF").inputs["Coat Weight"].default_value = .39
ink = material("Woven piping", "302B39", .69)
dark = material("Hood lining", "625664", .72)
white = material("Jacket · pearl ripstop", "EFEAF1", .62)
red = material("Jacket · poppy red", "EE2738", .57)
blue = material("Jacket · cobalt", "085ADB", .58)
yellow = material("Jacket · marigold", "FFBC19", .54)
short = material("Shorts · ivory twill", "EDE3DD", .75)
cuff = material("Ribbed knit", "D5CBD3", .79)
steel = material("Fasteners · satin nickel", "827680", .37, .69)
padding = material("Hood lining highlight", "99919E", .68)
glint = material("Corneal glint", "FFFDF9", .2, emission=.6)
logo_red = material("Signal · poppy", "FA3749", .36, emission=.34)
logo_blue = material("Signal · blue", "258FFF", .34, emission=.28)
logo_gold = material("Signal · gold", "FFC935", .36, emission=.26)

def mesh(name, points, faces, mats, paint=None, uvs=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.update()
    result = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(result)
    for mat in mats:
        data.materials.append(mat)
    for poly in data.polygons:
        poly.use_smooth = True
        if paint:
            poly.material_index = paint(poly.index)
    if uvs is not None:
        coords = data.uv_layers.new()
        for loop in data.loops:
            coords.data[loop.index].uv = uvs[loop.vertex_index]
    return result

def shell(name, center, radii, mat, steps=52, rows=34, sculpt=lambda x,y,z: (x,y,z)):
    if MOBILE:
        steps, rows = max(10,round(steps*.76)), max(6,round(rows*.78))
    points, faces = [], []
    for j in range(1, rows):
        polar = math.pi * j / rows
        for i in range(steps):
            a = TAU * i / steps
            p = sculpt(math.sin(polar)*math.cos(a), math.sin(polar)*math.sin(a), math.cos(polar))
            points.append(tuple(o + s * d for o,s,d in zip(center, radii, p)))
    points.extend((tuple(o + s*d for o,s,d in zip(center, radii, sculpt(0, 0, 1))),
                   tuple(o + s*d for o,s,d in zip(center, radii, sculpt(0, 0, -1)))))
    top, bottom = len(points)-2, len(points)-1
    for j in range(rows-2):
        for i in range(steps):
            ni = (i+1) % steps
            faces.append((j*steps+i, (j+1)*steps+i, (j+1)*steps+ni, j*steps+ni))
    start = (rows-2)*steps
    for i in range(steps):
        ni = (i+1) % steps
        faces.append((top, i, ni))
        faces.append((start+i, bottom, start+ni))
    return mesh(name, points, faces, [mat])

def tube(name, points, sizes, mats, resolution=40, ripple=None, paint=None):
    verts, faces = [], []
    for j, center in enumerate(points):
        tangent = (Vector(points[min(j+1, len(points)-1)]) - Vector(points[max(0,j-1)])).normalized()
        axis = Vector((0, 1, 0))
        if abs(axis.dot(tangent)) > .96:
            axis = Vector((1, 0, 0))
        axis = (axis - tangent * tangent.dot(axis)).normalized()
        second = tangent.cross(axis)
        for i in range(resolution):
            a = TAU * i / resolution
            fold = ripple(j,a) if ripple else 1
            verts.append(Vector(center) + fold*(axis*math.cos(a)*sizes[j][0] + second*math.sin(a)*sizes[j][1]))
    for j in range(len(points)-1):
        for i in range(resolution):
            ni = (i+1) % resolution
            faces.append((j*resolution+i, j*resolution+ni, (j+1)*resolution+ni, (j+1)*resolution+i))
    faces.extend((tuple(reversed(range(resolution))), tuple(range(len(verts)-resolution, len(verts)))))
    return mesh(name, verts, faces, mats,
        (lambda idx: paint(idx // resolution, TAU*(idx % resolution+.5)/resolution)) if paint else None)

def stroke(name, points, thickness, mat):
    bpy.ops.object.select_all(action="DESELECT")
    path = bpy.data.curves.new(name, "CURVE")
    path.dimensions = "3D"
    path.resolution_u = 10
    path.bevel_resolution = 2
    path.bevel_depth = thickness
    path.use_fill_caps = True
    spline = path.splines.new("BEZIER")
    spline.bezier_points.add(len(points)-1)
    for item, values in zip(spline.bezier_points, points):
        item.co = values[:3]
        item.radius = values[3] if len(values) > 3 else 1
        item.handle_left_type = item.handle_right_type = "AUTO"
    go = bpy.data.objects.new(name, path)
    bpy.context.collection.objects.link(go)
    go.data.materials.append(mat)
    bpy.context.view_layer.objects.active = go
    go.select_set(True)
    bpy.ops.object.convert(target="MESH")
    go.select_set(False)
    return go

def join(name, items):
    bpy.ops.object.select_all(action="DESELECT")
    for item in items:
        item.select_set(True)
    bpy.context.view_layer.objects.active = items[0]
    bpy.ops.object.join()
    result = bpy.context.view_layer.objects.active
    result.name = name
    result.select_set(False)
    return result

# 3D sculpt coordinates: z vertical, negative y toward the viewer.
def face_shape(x,y,z):
    # A broad forehead narrows into the lower right bulge and a smaller left cheek.
    cheek = math.exp(-((z+.42)/.36)**2)
    front = max(0, -y)
    lobes = .15 * cheek * math.exp(-((x-.68)/.42)**2)
    x = x*(.94 + .10*max(0,z) + .08*cheek) + .073*cheek + lobes
    y = y*(1+.08*cheek) - .14*cheek*front*math.exp(-((x+.27)/.65)**2)
    z = z - .04*max(0,x)*cheek
    return x,y,z

face = shell("Head · asymmetric cheek sculpt", (.0,.0,2.03), (.69,.51,.596), skin, 80, 50, face_shape)
def sculpt_key(obj, name, change):
    if obj.data.shape_keys is None:
        obj.shape_key_add(name="Basis")
    key = obj.shape_key_add(name=name)
    for vertex, target in zip(obj.data.vertices, key.data):
        target.co = change(vertex.co.copy())
    return key

def cheek_shift(v, side, amp):
    x,y,z = v
    influence = math.exp(-(((x-side*.47)/.27)**2 + ((y+.44)/.25)**2 + ((z-1.86)/.18)**2))
    return Vector((x + side*amp*.55*influence, y - amp*.84*influence, z))
for side, suffix in ((-1,"L"),(1,"R")):
    sculpt_key(face, "Puff"+suffix, lambda v, d=side: cheek_shift(v, d, .105))
    sculpt_key(face, "Poke"+suffix, lambda v, d=side: cheek_shift(v, d, -.085))

def face_front(x,z,gap=.0):
    position, _, _, _ = face_tree.ray_cast(Vector((x,-2,z)),Vector((0,1,0)))
    return (position.y if position is not None else -.45)-gap

blush_colors = face.data.color_attributes.new(name="Peach cheek tint", type="FLOAT_COLOR", domain="POINT")
for vertex, color in zip(face.data.vertices, blush_colors.data):
    x,y,z=vertex.co
    p=math.exp(-(((abs(x)-.46)/.24)**2+((z-1.87)/.16)**2+((y+.37)/.31)**2))
    color.color=(1,.99-.22*p,.98-.19*p,1)
face_tree = BVHTree.FromPolygons(
    [v.co for v in face.data.vertices], [p.vertices for p in face.data.polygons])
head_parts = [face]
def ear(side):
    # Folded outer helix and inset cartilage form a silhouette beyond the face.
    outer = shell("Ear"+("R" if side>0 else "L"), (side*.733,-.065,2.005), (.34,.105,.176), skin, 48, 24,
                  lambda x,y,z: (x, y*(.67+.20*(1-x*side)),
                  z*(.74-.39*x*side)+.60*x*side+.18*max(x*side,0)**2))
    inner = shell("Fold"+("R" if side>0 else "L"), (side*.765,-.149,2.021), (.223,.024,.101), skin_tint, 38, 20,
                  lambda x,y,z: (x,y,z*(.71-.34*x*side)+.69*x*side))
    return [outer, inner]

ear_parts = {suffix:ear(side) for side,suffix in ((-1,"L"),(1,"R"))}
# The nose and eyebrow marks remain dimensional in profile.
head_parts.append(shell("Nose · sculpted", (.025,-.522,1.988), (.057,.061,.039), skin, 36, 20,
                        lambda x,y,z:(x-.12*z,y,z)))
for sx in (-1,1):
    head_parts.append(stroke("Brow", [(sx*.15,-.487,2.338,.4),(sx*.237,-.509,2.367,1),
        (sx*.318,-.482,2.373,.92),(sx*.405,-.442,2.346,.12)], .012, brow))
for j,mat in enumerate((logo_red,logo_gold,logo_blue)):
    z = 1.885-j*.055
    head_parts.append(stroke("Painted cheek signal", [(x,face_front(x,h,.011),h,g) for x,h,g in
                            ((.407,z,.82),(.488,z+.009,1),(.554,z+.017,.82))], .011, mat))

# Procedural 512 px iris atlas, entirely original. Colored crystal ribbons, fine radial
# fibers and caustic rings are shaded in linear color space before glTF compression.
def iris_texture():
    n = 512
    y,x = np.mgrid[0:n,0:n]/(n-1)*2-1
    rr = np.sqrt(x*x+y*y)
    a = np.arctan2(y,x)
    theta = np.abs(np.sin(67*a + np.sin(rr*23+a*9)*.57))
    f = .36*np.exp(-((rr-.64)/.25)**2)+.20*np.exp(-((rr-.9)/.038)**2)
    rgba = np.ones((n,n,4),dtype=np.float32)
    rgba[:,:,:3] = (.009,.024,.047)
    rgba[:,:,:3] += f[:,:,None]*np.asarray((.08,.59,.62))
    rgba[:,:,:3] += ((1-theta)*f*.28)[:,:,None]*np.asarray((.29,.65,1))
    colors = ["69FFE2","75CCFF","FF4CAC","DEC7FF","FDDD6D","62FDF2","FFA7BD","A4EDFF","FFF5AA","7AB8FF","FB94DB"]
    for idx,(angle, color) in enumerate(zip((-2.74,-2.18,-1.65,-1.08,-.48,.07,.63,1.15,1.73,2.21,2.63),colors)):
        across = np.abs(np.arctan2(np.sin(a-angle),np.cos(a-angle)))*rr
        end = .72 + .20*np.sin(idx*1.6)**2
        blade = np.exp(-(across/(.011+.024*(1-rr)**2))**2)*np.clip((end-rr)*15,0,1)
        aura = np.exp(-(across/.056)**2)*np.clip((end+.1-rr)*8,0,1)*.15
        rgba[:,:,:3] += ((blade*.87+aura)*(1-.25*rr))[:,:,None]*np.asarray(rgb(color))
    for index in range(28):
        angle = index*2.39996
        dist = .19+.66*((index*41)%29)/28
        dot = np.exp(-((x-math.cos(angle)*dist)**2+(y-math.sin(angle)*dist)**2)/(.006+.008*(index%3))**2)
        rgba[:,:,:3] += dot[:,:,None]*np.asarray((.32,.59,.70))
    rgba[:,:,:3] += np.exp(-(rr/.087)**2)[:,:,None]*np.asarray((.9,.97,.78))
    rgba[:,:,:3] *= (1-.70*np.clip((rr-.92)*16,0,1))[:,:,None]
    rgba = np.clip(rgba,0,1)
    rgba[:,:,:3] = np.where(rgba[:,:,:3] <= .00313, rgba[:,:,:3]*12.92, 1.055*rgba[:,:,:3]**(1/2.4)-.055)
    image = bpy.data.images.new("Penlili vector iris · procedural", n,n,alpha=True)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    nodes = iris.node_tree.nodes
    bitmap = nodes.new("ShaderNodeTexImage")
    bitmap.image = image
    principled = nodes.get("Principled BSDF")
    iris.node_tree.links.new(bitmap.outputs["Color"], principled.inputs["Base Color"])
    iris.node_tree.links.new(bitmap.outputs["Color"], principled.inputs["Emission Color"])
iris_texture()

eyes = {}
for side,suffix in ((-1,"L"),(1,"R")):
    cx = side*.299
    cy = -.417 if side < 0 else -.444
    cz = 2.131 + (-.006 if side < 0 else .004)
    outer = shell("EyeRim"+suffix,(cx,cy,cz),(.196,.077,.215),skin_edge,52,32)
    white_eye = shell("EyeWhite"+suffix,(cx,cy-.014,cz-.004),(.180,.070,.196),ivory,52,32)
    # A concave outer rim, convex painted lens and separate specular glints.
    coords = [(cx,cy-.106,cz-.008)]
    uv = [(.5,.5)]
    faces = []
    for r in range(1,14):
        t = r/13
        for i in range(64):
            a = TAU*i/64
            x,z = math.cos(a)*t, math.sin(a)*t
            coords.append((cx + .161*x, cy-.106+.032*(t**2.25)+side*.017*x, cz+.174*z-.008))
            uv.append(((x+1)*.5, (z+1)*.5))
    for i in range(64):
        faces.append((0,1+i,1+(i+1)%64))
    for j in range(12):
        for i in range(64):
            n = (i+1)%64
            a,b = j*64+1,(j+1)*64+1
            faces.append((a+i,b+i,b+n,a+n))
    opal = mesh("Iris"+suffix, coords, faces, [iris], uvs=uv)
    top = shell("EyeCatch"+suffix,(cx-.056,cy-.104,cz+.103),(.034,.009,.017),glint,24,14,
                lambda x,y,z:(x-.6*z,y,z+.36*x))
    bead = shell("EyeSpark"+suffix,(cx+.071,cy-.104,cz+.055),(.010,.007,.010),glint,20,12)
    eyes[suffix] = (cz,[outer,white_eye,opal,top,bead])
    for part in eyes[suffix][1]:
        sculpt_key(part,"Blink",lambda v, h=cz:Vector((v.x,v.y,h+(v.z-h)*.055)))
        sculpt_key(part,"Squint",lambda v,h=cz:Vector((v.x,v.y,h+(v.z-h)*(.47 if v.z>h else .62))))
        sculpt_key(part,"Wide",lambda v,h=cz:Vector((v.x,v.y,h+(v.z-h)*1.065)))
    # Offset the lens and its separate glints across the cornea without
    # dragging the eyelid or the skin mesh along with the gaze.
    for part in (opal,top,bead):
        for axis in ("X","Y"):
            key=sculpt_key(part,"Gaze"+axis,lambda v,a=axis: Vector((
                v.x+(.024 if a=="X" else 0),v.y-.007,v.z+(.018 if a=="Y" else 0))))
            key.slider_min=-1
            key.slider_max=1
    head_parts.extend(eyes[suffix][1])

smile = stroke("Expression · smile line", [(x,face_front(x,z,.012),z,weight) for x,z,weight in
    ((-.102,1.809,.3),(-.06,1.796,1),(.024,1.795,.9),(.084,1.816,.96),(.103,1.843,.30))], .009, mouth)
sculpt_key(smile, "Smile", lambda v:Vector((v.x*1.5,face_front(v.x*1.5,v.z+(abs(v.x)-.05)*.49,.011)+.005*(v.y+.55),v.z+(abs(v.x)-.05)*.49)))
sculpt_key(smile, "Pout", lambda v:Vector((v.x*.67,v.y-.014,v.z-.013+(v.x+.03)**2*2.5)))
head_parts.append(smile)
mouth_open = shell("Expression · open mouth", (.001,face_front(0,1.796,.009),1.796), (.066,.013,.058), mouth,32,22)
tongue_obj = shell("Expression · tongue", (.003,face_front(0,1.776,.024),1.776), (.041,.013,.039), tongue,32,22)
head_parts.extend([mouth_open, tongue_obj])
for part,z in ((mouth_open,1.796),(tongue_obj,1.776)):
    sculpt_key(part,"Closed",lambda v,h=z:Vector((v.x*.01,v.y+.04,h+(v.z-h)*.01))).value = 1

# Tailored jacket. Continuous folded panels, stitching and closures are modeled
# separately so the turnaround and hanging hood are legible from both sides.
body_profile = [
    (.625,.332,.453),(.664,.340,.458),(.706,.346,.452),(.754,.339,.424),(.813,.319,.391),
    (.870,.308,.379),(.941,.320,.377),(1.024,.324,.375),(1.125,.308,.374),(1.210,.293,.361),
    (1.287,.272,.343),(1.349,.258,.352),(1.415,.230,.348),(1.463,.201,.314),
    (1.521,.191,.262),(1.567,.172,.233)]
body_mats = [white,red,blue,yellow,ink]
def body_color(row,a):
    u = (a/math.pi+1)%2
    is_front = u < .53 or u > 1.47
    if row in (0,2) and not is_front:
        return 4 if row == 2 else 0
    if row <= 1:
        return 3 if .14 < u < .34 or 1.34 < u < 1.53 else 0
    if row <= 4:
        if 1.53 < u < 1.92 or .36 < u < .54: return 2
        return 0
    if .23 < u < .36 and row >= 10 or 1.49 < u < 1.74 and row >= 10:
        return 3
    return 0 if 1.52 < u < 1.98 else 1

def folds(j,a):
    seam = math.sin(j*1.85 + a*5)
    bias = .015+.025*math.exp(-((j-7)/5)**2)
    return 1 + bias*(seam + .42*math.sin(a*11+j*.31)) + .009*math.sin(19*a-j*.3)
body = tube("Jacket · asymmetrical sewn panels", [(0,.025,z) for z,_,_ in body_profile],
            [(d,w) for _,d,w in body_profile], body_mats, 88, folds, body_color)
neck = shell("Neck", (0,-.014,1.555), (.206,.192,.183), skin,40,24)
spine_parts = [body,neck]
for direction in (-1,1):
    spine_parts.append(stroke("Pocket welt", [
       (direction*.338,-.232,.79,.62),(direction*.333,-.248,.92,.95),
       (direction*.295,-.265,1.04,1),(direction*.27,-.276,1.12,.48)], .010, ink))
# Front closure leans across the color blocks as in the original reference.
closure = [(.078,-.304,1.516),(.025,-.328,1.391),(-.017,-.357,1.206),
           (-.05,-.35,1.004),(-.111,-.347,.813),(-.15,-.347,.677)]
spine_parts += [stroke("Diagonal placket",closure,.038,white), stroke("Zip tape",[(x-.036,y-.029,z) for x,y,z in closure],.013,ink)]
teeth = []
for i in range(27):
    t = i/26
    z = .70 + t*.753
    x = -.193 + .258*t+.009*math.sin(t*math.pi)
    teeth.append(shell("Tooth",(x, -.372+.053*t*t,z),(.010,.006,.007),steel,10,6))
spine_parts.append(join("Zip teeth",teeth))
spine_parts.append(stroke("Marigold zip pull", [(.028,-.357,1.356),(.018,-.364,1.323),(.014,-.363,1.280)], .014,yellow))
for i,(x,z) in enumerate(((.073,1.461),(.005,1.268),(-.058,.972),(-.135,.735))):
    spine_parts.append(shell("Snap stud", (x,-.389+.044*(z-1.2)**2,z),(.028,.008,.027),steel,22,12))

# An open hood with the white back stripe on its own face islands.
hood_sections = [
  ((0,.245,1.227),.101,.11),((0,.298,1.259),.185,.158),((0,.312,1.306),.276,.199),
  ((0,.288,1.373),.337,.226),((0,.222,1.446),.363,.268),((0,.148,1.509),.376,.276)]
hood_verts, hood_faces = [], []
segments=76
for j,((cx,cy,z),w,d) in enumerate(hood_sections):
    for i in range(segments):
        a=TAU*i/segments
        x=math.sin(a)*w
        hood_verts.append((x,cy+math.cos(a)*d, z + .056*math.cos(a) + .015*math.sin(a*5+j*.9)))
for j in range(len(hood_sections)-1):
    for i in range(segments):
        n=(i+1)%segments
        hood_faces.append((j*segments+i,j*segments+n,(j+1)*segments+n,(j+1)*segments+i))
hood_faces.append(tuple(reversed(range(segments))))
spine_parts.append(mesh("Hood · red with pearl back stripe",hood_verts,hood_faces,[red,white],
                        lambda f: int(f<len(hood_faces)-1 and min(f%segments,segments-1-f%segments)<4)))
lip_points = [tuple(hood_verts[-segments+i%segments]) for i in range(0,segments+1,4)]
spine_parts.append(stroke("Hood raised lip", lip_points, .036, red))
lining = [(.90*x,.111+(y-.148)*.91,z-.019) for x,y,z in lip_points]
spine_parts.append(stroke("Hood soft lining",lining,.049,dark))
spine_parts.append(stroke("Hood lining fold",
    [(-.215,-.093,1.44),(-.113,-.2,1.49),(0,-.19,1.463),(.114,-.195,1.493),(.21,-.08,1.452)],.036,padding))

arm_parts, leg_parts = {},{}
for side,suffix in ((-1,"L"),(1,"R")):
    curve = [(side*x,y,z) for x,y,z in [
        (.272,.015,1.375),(.347,.018,1.342),(.403,.016,1.300),(.469,.012,1.244),
        (.532,-.001,1.182),(.585,-.017,1.126),(.624,-.032,1.098),
        (.662,-.039,1.066),(.700,-.049,1.007),(.743,-.066,.960),
        (.782,-.079,.923),(.806,-.088,.903)]]
    widths=[(.137,.166),(.18,.191),(.19,.189),(.184,.182),(.177,.170),(.16,.165),
            (.153,.15),(.165,.146),(.161,.141),(.152,.135),(.134,.120),(.120,.111)]
    def sleeves(row,a):
        if row >= 10: return 4
        if row == 1 and a < 2.65: return 3
        if row == 2 or row == 7: return 2 if a < 3.8 else (0 if side < 0 else 1)
        if row >= 8: return 0
        return 0 if side < 0 else 1
    sleeve=tube("Sleeve"+suffix,curve[:11],widths[:11],[white,red,blue,yellow,ink],52,
        lambda j,a: 1+.047*math.sin(6*a+j*1.29)+.026*math.sin(11*a-j*1.9)+.032*math.cos(j*2.4+3*a),sleeves)
    knit = tube("Rib-knit cuff"+suffix,
        [(side*.786,-.086,.926),(side*.811,-.095,.901),(side*.832,-.101,.880),(side*.843,-.106,.863)],
        [(.123,.111),(.117,.110),(.115,.106),(.111,.104)],[cuff,yellow,ink],72,
        lambda j,a:1+.025*math.cos(24*a),lambda j,a:2 if j>=2 else 1 if .55 < a < .98 else 0)
    hand=shell("Dumpling hand"+suffix,(side*.863,-.109,.835),(.122,.107,.141),skin,48,30,
               lambda x,y,z:(x-side*.36*z,y,z*(1.0+.10*x*side)))
    arm_parts[suffix]=(sleeve,knit,hand)
    pants=tube("Turned twill leg opening"+suffix,
        [(side*.221,.008,.785),(side*.225,.003,.708),(side*.224,.006,.651),(side*.219,.002,.599),
        (side*.219,-.001,.562),(side*.219,.001,.533)],[(.266,.215),(.273,.225),(.265,.223),(.248,.217),(.246,.208),(.235,.203)],
        [short,cuff],58,lambda j,a:1+.026*math.sin(a*6+j*1.4)+.020*math.sin(a*11-j*.48),
        lambda j,a: int(j==4))
    leg=shell("Dumpling leg"+suffix,(side*.222,-.018,.305),(.197,.243,.311),skin,56,34,
              lambda x,y,z:(x*(1+.12*max(0,-z)),y+.16*z,z+.10*max(0,-z)**3))
    leg_parts[suffix]=(pants,leg)

# Rig and skinning. Positions are expressed in the same sculpt coordinates.
armature=bpy.data.armatures.new("Penlili skeleton")
rig=bpy.data.objects.new("PenliliRig",armature)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active=rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
def bone(name, head, tail, parent=None):
    it=armature.edit_bones.new(name)
    it.head,it.tail=head,tail
    if parent:
        it.parent=armature.edit_bones[parent]
    return it
bone("Root",(0,0,.08),(0,0,.51))
bone("Spine",(0,0,.62),(0,0,1.53),"Root")
bone("Head",(0,0,1.545),(0,0,2.66),"Spine")
bone("Hair",(0,0,2.58),(0,0,3.31),"Head")
for d,s in ((-1,"L"),(1,"R")):
    bone("Ear."+s,(d*.54,0,1.99),(d*.94,-.11,2.16),"Head")
    bone("UpperArm."+s,(d*.33,.02,1.36),(d*.59,-.024,1.12),"Spine")
    bone("Forearm."+s,(d*.59,-.024,1.12),(d*.82,-.096,.88),"UpperArm."+s)
    bone("Hand."+s,(d*.82,-.096,.88),(d*.94,-.12,.77),"Forearm."+s)
    bone("Thigh."+s,(d*.220,.018,.678),(d*.222,-.015,.30),"Root")
    bone("Foot."+s,(d*.222,-.015,.30),(d*.222,-.17,.13),"Thigh."+s)
bpy.ops.object.mode_set(mode="OBJECT")
rig.select_set(False)

def weights(part, recipe):
    groups={}
    for vertex in part.data.vertices:
        for key,value in recipe(vertex.co).items():
            if value < .0001:
                continue
            if key not in groups:
                groups[key]=part.vertex_groups.new(name=key)
            groups[key].add([vertex.index],value,"REPLACE")
    mod=part.modifiers.new("Penlili skin","ARMATURE")
    mod.object=rig
    part.parent=rig
    part.select_set(True)
def rigid(part, name):
    weights(part,lambda _: {name:1})
for item in head_parts:
    rigid(item,"Head")
for item in spine_parts:
    rigid(item,"Spine")
for s,parts in ear_parts.items():
    for item in parts:
        rigid(item,"Ear."+s)
def smoothstep(a,b,x):
    t=max(0,min(1,(x-a)/(b-a)))
    return t*t*(3-2*t)
for s,(upper,knit,hand) in arm_parts.items():
    for item in (upper,knit,hand):
        def arm_weight(v,suffix=s):
            x=abs(v.x)
            spine=1-smoothstep(.23,.42,x)
            wrist=smoothstep(.77,.91,x)
            elbow=smoothstep(.52,.68,x)
            return {"Spine":spine,"UpperArm."+suffix:(1-spine)*(1-elbow),
                    "Forearm."+suffix:elbow*(1-wrist),"Hand."+suffix:wrist}
        weights(item,arm_weight)
for s,(pants,foot) in leg_parts.items():
    for item in (pants,foot):
        weights(item,lambda v,suffix=s:{"Thigh."+suffix:smoothstep(.18,.48,v.z),"Foot."+suffix:1-smoothstep(.18,.48,v.z)})

# Floating brand mark. Curves leave the surrounding volume genuinely open.
logo=[]
logo.append(stroke("Signal speech loop",[(.229,-.571,3.053),(.179,-.583,3.151),(.253,-.614,3.246),
  (.421,-.609,3.258),(.526,-.585,3.188),(.52,-.581,3.099),(.443,-.596,3.057),
  (.314,-.607,3.056),(.212,-.603,2.991),(.25,-.600,3.064)],.017,logo_red))
for sx,mat in ((.255,logo_red),(.383,logo_blue)):
    logo.append(stroke("Signal smile eye",[(sx,-.625,3.145,.69),(sx+.038,-.639,3.19,1),
                 (sx+.080,-.620,3.149,.67)],.013,mat))
for x,y,z,d,m in [(-.50,-.44,3.39,.14,logo_red),(-.62,-.32,3.27,.12,logo_gold),
        (-.37,-.40,3.63,.15,logo_blue),(.51,-.19,3.53,.12,logo_gold),
        (.39,-.30,3.81,.09,logo_red),(-.22,-.22,3.50,.12,logo_gold),
        (.60,-.16,3.14,.08,logo_red),(.01,-.42,3.23,.086,logo_blue)]:
    logo.append(stroke("Signal orbit stroke",[(x,y,z,.69),(x+d*.44,y-.008,z+d*.22,1),
        (x+d,y+.006,z+d*.39,.70)],.013,m))
    if d >= .11:
        logo.append(stroke("Signal orbit echo",[(x+d*.10,y,z-.054,.60),(x+d*.60,y-.014,z-.031,1),
          (x+d*.85,y,z-.019,.58)],.011,m))
for i,item in enumerate(logo):
    item.name="HairSignal"+str(i)
    rigid(item,"Hair")

# Keep brow/paint and seam pieces as separate editable objects; batching happens
# in the mobile viewer wherever a skin can be safely shared.
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
for item in rig.children:
    item.select_set(True)

# Animated poses use ordinary transform channels and can be re-keyed in Blender.
tracks={
 "Welcome":(1.65,{"Head":(0,0,-11),"UpperArm.R":(-27,-18,-53),"Forearm.R":(-42,24,-20),"Hand.R":(7,5,33)}),
 "Joy":(1.43,{"Spine":(-5,0,-7),"Head":(6,2,10),"UpperArm.L":(13,-26,29),"UpperArm.R":(12,23,-34),"Thigh.L":(-28,2,3),"Thigh.R":(21,-4,8)}),
 "Shy":(1.92,{"Head":(11,-10,15),"Spine":(6,-4,9),"Forearm.L":(-29,16,11),"Forearm.R":(-25,-16,-13)}),
 "Curious":(1.62,{"Spine":(12,3,-4),"Head":(-7,11,-17),"Hand.L":(9,11,7)}),
 "Pout":(1.35,{"Spine":(-8,0,0),"Head":(5,1,5),"UpperArm.L":(-23,7,25),"UpperArm.R":(-26,-10,-22)}),
 "Surprise":(1.05,{"Head":(-11,0,4),"Spine":(-11,0,3),"UpperArm.L":(13,-19,20),"UpperArm.R":(13,12,-20),"Ear.L":(12,-7,15),"Ear.R":(12,7,-14)}),
 "Wink":(1.34,{"Head":(-4,14,12),"Spine":(-4,1,-5),"Hand.L":(14,0,-12)}),
 "Content":(2.25,{"Head":(10,0,-7),"Spine":(7,0,8),"Forearm.L":(-7,7,4),"Forearm.R":(-6,-5,-2)}),
 "Drowsy":(2.40,{"Head":(15,5,9),"Spine":(-6,1,0),"UpperArm.L":(-33,2,40),"Forearm.L":(-52,-18,12),"Hand.L":(14,-12,8)}),
 "Sleep":(3.5,{"Head":(14,12,19),"Spine":(20,5,-13),"Thigh.L":(-39,8,-9),"Thigh.R":(-36,-6,7),"Forearm.L":(-23,-4,15),"Forearm.R":(-28,5,-16)}),
 "Play":(1.73,{"Head":(-4,0,-7),"Spine":(10,0,6),"Thigh.L":(-30,7,-13),"Thigh.R":(21,-6,9),"UpperArm.L":(2,-17,37),"UpperArm.R":(-13,9,-46)}),
 "Feed":(2.65,{"Head":(4,0,5),"Spine":(10,0,4),"UpperArm.L":(-46,22,13),"UpperArm.R":(-44,-25,-12),"Forearm.L":(-48,8,22),"Forearm.R":(-48,-9,-23),"Hand.L":(8,0,14),"Hand.R":(13,0,-9)}),
 "Tickle":(1.40,{"Head":(-5,-8,-12),"Spine":(-10,14,-10),"UpperArm.L":(-18,7,16),"UpperArm.R":(-12,-7,-20),"Forearm.L":(-25,-5,14),"Forearm.R":(-27,6,-15)}),
 "HighFive":(1.25,{"Head":(0,8,-9),"UpperArm.R":(-28,-5,-54),"Forearm.R":(-57,10,-21),"Hand.R":(-12,-6,13)}),
}
scene=bpy.context.scene
scene.render.fps=30
rig.animation_data_create()
all_bones=set().union(*(pose.keys() for _,pose in tracks.values()))
for name,(seconds,pose) in tracks.items():
    action=bpy.data.actions.new(name)
    action.use_fake_user=True
    rig.animation_data.action=action
    end=round(30*seconds)+1
    for t,gain in ((0,0),(.218,1),(.46,.79),(.68,1),(.85,.72),(1,0)):
        frame=round(t*(end-1))+1
        for key in all_bones:
            part=rig.pose.bones[key]
            angles=pose.get(key,(0,0,0))
            wave=math.sin(t*TAU*2.3)*.36 if key=="Hand.R" and name=="Welcome" and gain else 0
            part.rotation_mode="XYZ"
            part.rotation_euler=[math.radians(a*gain)+(wave if i==2 else 0) for i,a in enumerate(angles)]
            part.keyframe_insert(data_path="rotation_euler",frame=frame,group=key)
        root=rig.pose.bones["Root"]
        root.location=(0, .19*max(0,math.sin(t*math.pi*2)) if name in {"Joy","Play","Surprise"} else 0,0)
        root.keyframe_insert(data_path="location",frame=frame,group="Root")
    rig.animation_data.action=None
    track=rig.animation_data.nla_tracks.new()
    track.name=name
    strip=track.strips.new(name,1,action)
    track.mute=True

for part in rig.pose.bones:
    part.location=(0,0,0)
    part.rotation_mode="XYZ"
    part.rotation_euler=(0,0,0)
scene.frame_set(1)
bpy.context.preferences.filepaths.save_version=0
rig["Runtime coordinate conversion"] = "GLB meters, +Y up, +Z front"
scene["Penlili"] = "Original by the Penlia brand. Scene, mesh, materials, rig and authored pose clips."
scene["Volume"] = "Mobile ray-march geometry and star positions are editable in scripts/penlili/viewer.js."
if MOBILE:
    # Merge stable topology by attachment and hit category. The one shared
    # armature modifier remains on each batch and retains all vertex weights.
    join("Mobile Jacket",spine_parts)
    join("Mobile Sleeves Hand L",list(arm_parts["L"]))
    join("Mobile Sleeves Hand R",list(arm_parts["R"]))
    join("Mobile Legs",list(leg_parts["L"])+list(leg_parts["R"]))
    join("Mobile Ears",ear_parts["L"]+ear_parts["R"])
    join("Mobile HairSignal",logo)
    join("Mobile Head details",[part for part in head_parts
        if part != face and part.data.shape_keys is None])
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    for part in rig.children:
        part.select_set(True)
    for track in rig.animation_data.nla_tracks:
        track.mute=False
    bpy.ops.export_scene.gltf(filepath=str((OUT/"penlili.glb").resolve()),
        export_format="GLB", use_selection=True, export_skins=True, export_morph=True,
        export_morph_normal=False, export_animation_mode="NLA_TRACKS",
        export_frame_range=False, export_optimize_animation_size=True)
else:
    # The editable Blender file carries the optical volumes as well as the rig.
    for name, center, radii, color in [
        ("Crown",(.0,0,2.65),(.69,.49,.33),"FFF5FA"),
        ("Cobalt trail",(.14,.11,3.68),(.34,.34,.63),"B0C6FF"),
        ("Marigold left",(-.40,.02,3.24),(.38,.43,.45),"FFDB87"),
        ("Marigold rim",(.53,.12,2.83),(.40,.35,.40),"F7E4A1"),
        ("Coral curl",(.41,-.16,3.37),(.40,.32,.43),"FFABBD"),
        ("Coral base",(-.44,-.18,2.84),(.43,.37,.35),"FFD2DC"),
    ]:
        mat=bpy.data.materials.new("Optical fog | "+name)
        mat.use_nodes=True
        nodes=mat.node_tree.nodes
        nodes.clear()
        out=nodes.new("ShaderNodeOutputMaterial")
        volume=nodes.new("ShaderNodeVolumePrincipled")
        volume.inputs["Color"].default_value=rgb(color)+(1,)
        volume.inputs["Emission Color"].default_value=rgb(color)+(1,)
        coords=nodes.new("ShaderNodeTexCoord")
        subtract=nodes.new("ShaderNodeVectorMath")
        subtract.operation="SUBTRACT"
        subtract.inputs[1].default_value=(.5,.5,.5)
        length=nodes.new("ShaderNodeVectorMath")
        length.operation="LENGTH"
        falloff=nodes.new("ShaderNodeMapRange")
        falloff.inputs["From Min"].default_value=.10
        falloff.inputs["From Max"].default_value=.5
        falloff.inputs["To Min"].default_value=1.3
        falloff.inputs["To Max"].default_value=0
        for source,target in ((coords.outputs["Generated"],subtract.inputs[0]),
             (subtract.outputs[0],length.inputs[0]),(length.outputs["Value"],falloff.inputs["Value"]),
             (falloff.outputs["Result"],volume.inputs["Density"]),(volume.outputs[0],out.inputs["Volume"])):
            mat.node_tree.links.new(source,target)
        volume.inputs["Emission Strength"].default_value=.024
        fog=shell("Quantum hair | "+name,center,radii,mat,22,16)
        rigid(fog,"Hair")
        fog.display_type="WIRE"
    # Turnaround camera and lighting are editable scene objects.
    def aim(obj, p):
        obj.rotation_euler=(Vector(p)-obj.location).to_track_quat("-Z","Y").to_euler()
    studio = bpy.data.collections.new("Studio · source review")
    scene.collection.children.link(studio)
    cam=bpy.data.objects.new("Turnaround camera", bpy.data.cameras.new("Penlili camera"))
    studio.objects.link(cam)
    cam.location=(.0,-8.5,2.56)
    aim(cam,(0,0,2.15))
    cam.data.type="ORTHO"
    cam.data.ortho_scale=4.85
    scene.camera=cam
    for lamp_name,loc,strength,size,color in [
            ("Window key",(-3,-4,6),610,4,(1,.83,.76)),
            ("Blue bounce",(3,-.8,3.1),350,4,(.79,.88,1)),
            ("Hair edge",(0,3.7,5.4),520,3,(1,.92,.90))]:
        data=bpy.data.lights.new(lamp_name,"AREA")
        data.energy,data.size,data.color=strength,size,color
        lamp=bpy.data.objects.new(lamp_name,data)
        studio.objects.link(lamp)
        lamp.location=loc
        aim(lamp,(0,0,2.10))
    scene.world.use_nodes=True
    scene.world.node_tree.nodes.get("Background").inputs["Color"].default_value=(.68,.65,.75,1)
    scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value=.28
    scene.render.engine="CYCLES"
    scene.cycles.samples=28
    scene.render.resolution_x,scene.render.resolution_y = 680,850
    scene.render.film_transparent=True
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.wm.save_as_mainfile(filepath=str((OUT/"penlili.blend").resolve()),compress=True)
