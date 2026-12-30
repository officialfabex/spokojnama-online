import bpy
import math
import os
from mathutils import Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")
os.makedirs(OUT, exist_ok=True)

def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for data in bpy.data.materials:
        if data.users == 0: bpy.data.materials.remove(data)

def mat(name, color, roughness=0.72):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Roughness'].default_value = roughness
    return m

def finish(obj, material, name):
    obj.name = name
    obj.data.materials.append(material)
    return obj

def cube(name, loc, scale, material, bevel=0.08):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = o.modifiers.new('Soft rounded edges', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
        o.modifiers.new('Weighted corner normals', 'WEIGHTED_NORMAL')
    return finish(o, material, name)

def uv(name, loc, scale, material, segments=20, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1, location=loc)
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.object.shade_smooth()
    return finish(o, material, name)

def cyl(name, a, b, radius, material, vertices=12, r2=None):
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius, radius2=radius if r2 is None else r2,
                                    depth=d.length, location=(a+b)/2)
    o = bpy.context.object
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    o.modifiers.new('Weighted corner normals', 'WEIGHTED_NORMAL')
    return finish(o, material, name)

def line(name, a, b, radius, material):
    return cyl(name, a, b, radius, material, 12)

def star(name, x, y, z, radius, material):
    verts=[]
    for i in range(10):
        ang=math.pi/2+i*math.pi/5
        r=radius if i%2==0 else radius*.43
        verts.append((x+math.cos(ang)*r, y, z+math.sin(ang)*r))
    mesh=bpy.data.meshes.new(name+' mesh'); mesh.from_pydata(verts, [], [list(range(10))]); mesh.materials.append(material)
    o=bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(o)
    sol=o.modifiers.new('Raised emblem','SOLIDIFY'); sol.thickness=.035
    bevel=o.modifiers.new('Soft emblem edge','BEVEL'); bevel.width=.018; bevel.segments=2
    return o

def eyes(name, x, y, z, spacing, sclera, pupil, scale=.1):
    for i,dx in enumerate([-spacing/2, spacing/2]):
        uv(name+' eye white '+str(i), (x+dx,y,z), (scale,scale*.48,scale*1.15), sclera, 16, 10)
        uv(name+' pupil '+str(i), (x+dx,y-scale*.42,z-.005), (scale*.42,scale*.25,scale*.5), pupil, 12, 8)

def export(name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects: o.select_set(True)
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name+'.glb'), export_format='GLB', use_selection=True)

def start(name):
    clear_scene()
    return {k:mat(k,v) for k,v in {
        'ink':(.055,.075,.09),'dark':(.105,.13,.15),'skin':(.30,.135,.085),
        'skinlight':(.75,.48,.34),'orange':(1,.245,.035),'red':(.88,.025,.035),
        'green':(.12,.48,.035),'lime':(.36,.8,.08),'purple':(.24,.025,.68),
        'blue':(.16,.27,.68),'white':(.96,.98,1),'black':(.025,.025,.03),
        'yellow':(1,.75,.16),'shoe':(.52,.92,.05)
    }.items()}

# Figure 1: tiny dark jacket, deep brown face, blue trousers and bright shoes.
m=start('01 — Pan w czarnym płaszczu')
cube('Long charcoal coat',(0,0,1.12),(.72,.36,1.25),m['dark'],.13)
uv('Warm brown face',(0,-.015,2.01),(.27,.25,.32),m['skin'])
cube('Short dark hair',(0,.005,2.25),(.48,.37,.15),m['ink'],.08)
for x in [-.1,.1]: uv('Tiny eye',(x,-.252,2.04),(.028,.018,.035),m['white'],12,8)
line('Mouth',(-.075,-.255,1.92),(.075,-.255,1.92),.015,m['ink'])
for s in [-1,1]:
    x=s*.48
    line('Coat sleeve', (s*.32,0,1.65),(x,0,1.05),.13,m['dark'])
    uv('Hand',(x,-.005,.98),(.1,.09,.13),m['skinlight'])
    line('Blue trouser',(s*.17,0,.53),(s*.18,0,.13),.07,m['blue'])
    uv('Lime shoe',(s*.2,-.09,.09),(.22,.15,.095),m['shoe'])
cube('Small red white blue chest badge',(-.22,-.19,1.73),(.1,.025,.055),m['white'],.01)
cube('Badge red stripe',(-.22,-.208,1.74),(.095,.012,.02),m['red'],.004)
export('czarny-plaszcz')

# Figure 2: orange star jumper, warm face and long tapered purple trousers.
m=start('02 — Pomarańczowa gwiazda')
uv('Head',(0,0,2.02),(.31,.28,.3),m['skinlight'])
uv('Swept dark hair',(-.13,-.01,2.23),(.25,.23,.12),m['ink'])
for i in range(5):
    x=-.25+i*.12
    line('Spiky hair',(x,0,2.18),(x-.05,-.015,2.48+(i%2)*.08),.035,m['white'])
cube('Orange star sweater',(0,0,1.42),(.76,.42,.93),m['orange'],.17)
line('Left arm',(-.36,0,1.72),(-.42,0,.92),.12,m['orange'])
line('Right arm',(.36,0,1.72),(.39,0,.92),.12,m['orange'])
for x in [-.42,.39]: uv('Hand',(x,-.01,.9),(.1,.09,.11),m['skinlight'])
star('Raised red chest star',.1,-.226,1.58,.2,m['red'])
cyl('Purple trousers',(0,0,.94),(0,0,.18),.22,m['purple'],12,.075)
line('Left trouser',(-.09,0,.32),(-.12,0,.08),.055,m['purple'])
line('Right trouser',(.09,0,.32),(.12,0,.08),.055,m['purple'])
for x in [-.12,.12]: uv('Shoe',(x,-.06,.055),(.12,.15,.055),m['ink'],16,8)
eyes('Orange hero',0,-.248,2.04,.17,m['white'],m['ink'],.07)
export('pomaranczowa-gwiazda')

# Figure 3: square green creature with splayed arms, little spikes and long legs.
m=start('03 — Zielony kolec')
cube('Soft square green torso',(0,0,1.32),(.98,.48,.87),m['green'],.2)
uv('Green round head',(0,0,1.98),(.37,.33,.32),m['green'])
for i in range(9):
    ang=math.pi*(i+1)/10
    base=(math.cos(ang)*.29,0,2.16+math.sin(ang)*.12)
    tip=(math.cos(ang)*(.48 if i%2==0 else .38),0,2.2+math.sin(ang)*(.4 if i%2==0 else .29))
    cyl('Pointy green hair',base,tip,.11,m['green'],7,.012)
eyes('Green friend',0,-.30,2.0,.22,m['white'],m['black'],.09)
uv('Nose',(0,-.34,1.9),(.055,.04,.05),m['white'],12,8)
for s in [-1,1]:
    line('Green leg',(s*.26,0,.9),(s*.28,0,.12),.065,m['green'])
    uv('Rounded green shoe',(s*.31,-.06,.075),(.22,.15,.08),m['green'])
    line('Skin arm',(s*.48,0,1.58),(s*.7,0,1.22),.075,m['skinlight'])
    uv('Yellow mitten',(s*.73,-.01,1.2),(.12,.11,.14),m['yellow'])
export('zielony-kolec')

# Figure 4: vivid red imp/blob with expressive eyes, floppy arms and tiny horns.
m=start('04 — Czerwony stworek')
uv('Round red body',(0,0,1.18),(.45,.32,.72),m['red'])
uv('Large red head',(.02,0,1.83),(.48,.34,.43),m['red'])
for x in [-.3,-.08,.17,.35]:
    cyl('Head tuft',(x,0,2.1),(x+(-.08 if x<0 else .07),0,2.4+(0.04 if x in [-.08,.17] else 0)),.12,m['red'],7,.005)
for s in [-1,1]:
    line('Floppy red arm',(s*.34,0,1.52),(s*.57,0,1.14),.12,m['red'])
    uv('Hand claw',(s*.59,-.01,1.1),(.12,.12,.16),m['red'])
    line('Red leg',(s*.2,0,.66),(s*.28,0,.16),.095,m['red'])
    uv('Red foot',(s*.32,-.05,.12),(.21,.15,.11),m['red'])
eyes('Red gremlin',.03,-.31,1.89,.23,m['white'],m['black'],.115)
line('Wide grin',(-.08,-.322,1.68),(.18,-.322,1.68),.018,m['ink'])
for x in [-.09,0,.09]:
    line('Little fang',(x,-.33,1.69),(x,-.33,1.62),.015,m['white'])
export('czerwony-stworek')

# Save the editable source scene containing all four designs.
clear_scene()
avatars = ['czarny-plaszcz','pomaranczowa-gwiazda','zielony-kolec','czerwony-stworek']
for i, name in enumerate(avatars):
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT,name+'.glb'))
    for obj in bpy.context.selected_objects:
        obj.location.x += (i-1.5)*2.1

ground_mat = mat('deep teal stage', (.025,.11,.14))
bpy.ops.mesh.primitive_plane_add(size=200, location=(0,0,-.04))
finish(bpy.context.object, ground_mat, 'Stage floor')
for x in [-4.6,-2.5,-.4,1.7]:
    platform_mat=mat('platform '+str(x), (.055,.21,.23))
    cube('Rounded character plinth',(x,0,-.18),(1.55,1.1,.22),platform_mat,.18)

world = bpy.context.scene.world
world.color = (.075,.075,.075)
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value=(.025,.055,.07,1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value=.45

bpy.ops.object.camera_add(location=(0,-12,4.3))
camera=bpy.context.object; camera.name='Portrait preview camera'
camera.rotation_euler=(Vector((0,0,1.15))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO'; camera.data.ortho_scale=9.4
bpy.context.scene.camera=camera

def area(name, loc, power, size, color, aim):
    bpy.ops.object.light_add(type='AREA', location=loc)
    lamp=bpy.context.object; lamp.name=name; lamp.data.energy=power; lamp.data.shape='DISK'; lamp.data.size=size; lamp.data.color=color
    lamp.rotation_euler=(Vector(aim)-lamp.location).to_track_quat('-Z','Y').to_euler()
area('Large softbox',(0,-6,8),1050,7,(.74,.87,1),(0,0,1))
area('Warm rim',(-5,2,5),850,5,(1,.4,.18),(0,0,1))
area('Mint rim',(5,2,5),1000,5,(.22,1,.75),(0,0,1))

scene=bpy.context.scene
scene.render.engine='BLENDER_EEVEE'
scene.eevee.taa_render_samples=48
scene.render.resolution_x=1440; scene.render.resolution_y=820; scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.filepath=os.path.join(OUT,'podglad-postaci.png')
scene.view_settings.view_transform='AgX'
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'spokojnama-postacie.blend'))
print('Created four GLB avatars and the Blender 5.3 source project.')

