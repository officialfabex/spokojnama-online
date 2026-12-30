"""Build four polished, rigged cartoon avatars and a Blender 5.3 preview."""
import bpy
import math
import os
from mathutils import Vector

ROOT=os.path.dirname(os.path.abspath(__file__))
OUT=os.path.join(ROOT,'models')
os.makedirs(OUT,exist_ok=True)
PARTS=[]

def clear():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes,bpy.data.curves,bpy.data.armatures,bpy.data.cameras,bpy.data.lights,bpy.data.materials):
        for item in list(datablocks):
            if item.users==0: datablocks.remove(item)

def material(name,color,rough=.52,metal=0,sub=0):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value=(*color,1); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    noise=m.node_tree.nodes.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value=115 if rough>.6 else 68; noise.inputs['Detail'].default_value=2.2
    bump=m.node_tree.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value=.06 if rough>.6 else .025; bump.inputs['Distance'].default_value=.018
    m.node_tree.links.new(noise.outputs['Fac'],bump.inputs['Height']); m.node_tree.links.new(bump.outputs['Normal'],b.inputs['Normal'])
    if 'Subsurface Weight' in b.inputs: b.inputs['Subsurface Weight'].default_value=sub
    return m

def record(o,mat,bone):
    o.name=bone+' · '+o.name; o.data.materials.append(mat); PARTS.append((o,bone)); return o

def apply(o):
    bpy.context.view_layer.objects.active=o; o.select_set(True)
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    o.select_set(False)

def uv(name,loc,scale,mat,bone,seg=32,rings=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=rings,radius=1,location=loc)
    o=bpy.context.object; o.name=name; o.scale=scale; bpy.ops.object.shade_smooth(); apply(o); return record(o,mat,bone)

def box(name,loc,size,mat,bone,bevel=.08):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc); o=bpy.context.object; o.name=name; o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        mod=o.modifiers.new('Hand finished soft corners','BEVEL'); mod.width=bevel; mod.segments=4
        o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL'); bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier=mod.name); bpy.ops.object.modifier_apply(modifier='Weighted corner normals')
    apply(o); return record(o,mat,bone)

def tube(name,a,b,r1,mat,bone,verts=20,r2=None):
    a,b=Vector(a),Vector(b); d=b-a
    bpy.ops.mesh.primitive_cone_add(vertices=verts,radius1=r1,radius2=r1 if r2 is None else r2,depth=d.length,location=(a+b)*.5)
    o=bpy.context.object; o.name=name; o.rotation_mode='QUATERNION'; o.rotation_quaternion=d.to_track_quat('Z','Y'); o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL'); apply(o)
    return record(o,mat,bone)

def path(name,points,r,mat,bone):
    c=bpy.data.curves.new(name,'CURVE'); c.dimensions='3D'; c.resolution_u=16; c.bevel_depth=r; c.bevel_resolution=4
    s=c.splines.new('BEZIER'); s.bezier_points.add(len(points)-1)
    for p,co in zip(s.bezier_points,points): p.co=co; p.handle_left_type='AUTO'; p.handle_right_type='AUTO'
    o=bpy.data.objects.new(name,c); bpy.context.collection.objects.link(o); return record(o,mat,bone)

def star(name,x,y,z,r,mat,bone='chest'):
    v=[]
    for i in range(10):
        a=math.pi/2+i*math.pi/5; rr=r if i%2==0 else r*.46; v.append((x+math.cos(a)*rr,y,z+math.sin(a)*rr))
    mesh=bpy.data.meshes.new(name); mesh.from_pydata(v,[],[list(range(10))]); mesh.materials.append(mat)
    o=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(o); sol=o.modifiers.new('Raised applique','SOLIDIFY'); sol.thickness=.045; bevel=o.modifiers.new('Rounded applique edge','BEVEL'); bevel.width=.018; bevel.segments=3
    bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier=sol.name); bpy.ops.object.modifier_apply(modifier=bevel.name); return record(o,mat,bone)

def eyes(name,x,y,z,spacing,white,iris,pupil,bone='head',size=.105,look=0):
    for j,dx in enumerate([-spacing/2,spacing/2]):
        uv(name+' socket',(x+dx,y+.035,z), (size*1.35,size*.38,size*1.55),pupil,bone,24,16)
        uv(name+' sclera',(x+dx,y-.005,z),(size,size*.45,size*1.18),white,bone,28,18)
        uv(name+' iris',(x+dx+look,y-size*.38,z-.005),(size*.55,size*.3,size*.67),iris,bone,24,16)
        uv(name+' pupil',(x+dx+look,y-size*.61,z-.005),(size*.29,size*.17,size*.4),pupil,bone,20,12)
        uv(name+' catchlight',(x+dx+look-size*.14,y-size*.75,z+size*.22),(size*.12,size*.08,size*.14),white,bone,12,8)

def bones_for(rig):
    specs={
      'root':((0,0,.03),(0,0,.88),None), 'pelvis':((0,0,.78),(0,0,1.08),'root'),
      'spine':((0,0,1.02),(0,0,1.43),'pelvis'), 'chest':((0,0,1.38),(0,0,1.7),'spine'),
      'neck':((0,0,1.66),(0,0,1.86),'chest'),'head':((0,0,1.82),(0,0,2.2),'neck'),
      'upper_arm.L':((-.32,0,1.62),(-.49,0,1.24),'chest'),'forearm.L':((-.49,0,1.24),(-.54,-.01,.98),'upper_arm.L'),'hand.L':((-.54,-.01,.98),(-.55,-.03,.82),'forearm.L'),
      'upper_arm.R':((.32,0,1.62),(.49,0,1.24),'chest'),'forearm.R':((.49,0,1.24),(.54,-.01,.98),'upper_arm.R'),'hand.R':((.54,-.01,.98),(.55,-.03,.82),'forearm.R'),
      'thigh.L':((-.17,0,.93),(-.18,0,.52),'pelvis'),'shin.L':((-.18,0,.52),(-.18,0,.14),'thigh.L'),'foot.L':((-.18,0,.14),(-.18,-.25,.08),'shin.L'),
      'thigh.R':((.17,0,.93),(.18,0,.52),'pelvis'),'shin.R':((.18,0,.52),(.18,0,.14),'thigh.R'),'foot.R':((.18,0,.14),(.18,-.25,.08),'shin.R')}
    bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); bpy.context.view_layer.objects.active=rig; bpy.ops.object.mode_set(mode='EDIT')
    for name,(h,t,parent) in specs.items():
        b=rig.data.edit_bones.new(name); b.head=h; b.tail=t
        if parent: b.parent=rig.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig

def make_rig_and_mesh(label):
    data=bpy.data.armatures.new(label+' · skeleton'); rig=bpy.data.objects.new(label+' · RIG',data); bpy.context.collection.objects.link(rig); bones_for(rig); rig.show_in_front=True; rig.display_type='WIRE'
    # Curves (smiles, seams and tails) must become meshes before weight assignment/join.
    bpy.ops.object.select_all(action='DESELECT')
    for o,_ in PARTS: o.select_set(True)
    bpy.context.view_layer.objects.active=PARTS[0][0]
    bpy.ops.object.convert(target='MESH')
    for o,bone in PARTS:
        vg=o.vertex_groups.get(bone) or o.vertex_groups.new(name=bone); vg.add(list(range(len(o.data.vertices))),1.0,'REPLACE')
    bpy.ops.object.select_all(action='DESELECT')
    for o,_ in PARTS: o.select_set(True)
    active=PARTS[0][0]; bpy.context.view_layer.objects.active=active; bpy.ops.object.join(); mesh=bpy.context.object; mesh.name=label+' · weighted mesh'
    mod=mesh.modifiers.new('Character rig','ARMATURE'); mod.object=rig
    mesh.parent=rig
    PARTS.clear()
    return rig,mesh

def animate(rig):
    rig.animation_data_create()
    for bone in rig.pose.bones: bone.rotation_mode='XYZ'
    def clip(name,frames,fn):
        action=bpy.data.actions.new(name); rig.animation_data.action=action
        for frame in frames:
            bpy.context.scene.frame_set(frame); fn(frame)
            for b in rig.pose.bones: b.keyframe_insert(data_path='rotation_euler',frame=frame,group=b.name)
        # Blender's default keyframe interpolation is smooth Bezier.
        rig.animation_data.action=None
        track=rig.animation_data.nla_tracks.new(); track.name=name; strip=track.strips.new(name,frames[0],action); strip.blend_type='REPLACE'
    def pose_idle(f):
        phase=(f-1)/48*math.tau
        rig.pose.bones['head'].rotation_euler[1]=math.sin(phase)*.025
        rig.pose.bones['upper_arm.L'].rotation_euler[1]=math.sin(phase)*.035
        rig.pose.bones['upper_arm.R'].rotation_euler[1]=-math.sin(phase)*.035
        rig.pose.bones['chest'].rotation_euler[1]=math.sin(phase)*.012
    def pose_walk(f):
        phase=(f-1)/24*math.tau; swing=math.sin(phase)*.38
        rig.pose.bones['thigh.L'].rotation_euler[1]=swing; rig.pose.bones['thigh.R'].rotation_euler[1]=-swing
        rig.pose.bones['shin.L'].rotation_euler[1]=max(0,-swing)*.65; rig.pose.bones['shin.R'].rotation_euler[1]=max(0,swing)*.65
        rig.pose.bones['upper_arm.L'].rotation_euler[1]=-swing*.72; rig.pose.bones['upper_arm.R'].rotation_euler[1]=swing*.72
        rig.pose.bones['forearm.L'].rotation_euler[1]=.08; rig.pose.bones['forearm.R'].rotation_euler[1]=.08
        rig.pose.bones['chest'].rotation_euler[1]=math.sin(phase*2)*.025
    clip('Idle · spokojny oddech',[1,13,25,37,49],pose_idle)
    clip('Walk · spacer',[1,7,13,19,25],pose_walk)
    bpy.context.scene.frame_set(1)

def build_one(index):
    clear(); PARTS.clear()
    ink=material('Ink · soft charcoal',(.025,.038,.045),.72); black=material('Deep black',(.008,.013,.017),.58)
    white=material('Warm ivory',(.93,.94,.85),.3); skin=material('Skin · warm',(.40,.19,.12),.46,sub=.08); skin2=material('Skin · soft',(.75,.49,.35),.44,sub=.1)
    orange=material('Persimmon orange',(.91,.18,.018),.65); red=material('Signal red',(.78,.018,.025),.5); green=material('Leaf green',(.075,.35,.025),.58)
    lime=material('Lime',(.38,.8,.075),.42); purple=material('Iris purple',(.23,.035,.68),.3); blue=material('Denim blue',(.09,.18,.43),.72)
    gold=material('Warm yellow',(.98,.65,.14),.42); iris=material('Deep teal iris',(.04,.34,.38),.25); gray=material('Seam gray',(.29,.34,.34),.75)
    shoe=material('Rubber sole',(.045,.065,.07),.8); pale=material('Hair highlight',(.78,.8,.74),.37); darkbrown=material('Brows',(.10,.035,.022),.7)
    labels=['The Quiet One','Star Sweater','Little Sprout','Red Gremlin']
    label=labels[index]
    # Shared body proportions, split at every major joint for a usable full body rig.
    if index==0:
        # Dark coat, tapered trousers, warm face, close cropped hair and little tricolour badge.
        box('Long tailored coat',(0,0,1.22),(.76,.42,1.02),ink,'spine',.17)
        box('Inner shirt',(0,-.222,1.5),(.27,.025,.42),gray,'chest',.035)
        path('Coat front seam',[(0,-.22,.78),(0,-.225,1.13),(0,-.225,1.67)],.012,gray,'spine')
        for z in [1.03,1.24,1.44]: uv('Brass coat button',(.08,-.245,z),(.028,.018,.028),gold,'chest',16,10)
        box('Waistband',(0,0,.86),(.42,.36,.25),blue,'pelvis',.095)
        for s in [-1,1]:
            x=s*.48; bone='upper_arm.L' if s<0 else 'upper_arm.R'; fore='forearm.L' if s<0 else 'forearm.R'; hand='hand.L' if s<0 else 'hand.R'; thigh='thigh.L' if s<0 else 'thigh.R'; shin='shin.L' if s<0 else 'shin.R'; foot='foot.L' if s<0 else 'foot.R'
            tube('Coat upper sleeve',(s*.32,0,1.64),(s*.46,0,1.24),.135,ink,bone,24,.115); uv('Elbow seam',(s*.46,0,1.24),(.12,.12,.12),ink,fore)
            tube('Coat cuff', (s*.46,0,1.22),(s*.5,0,1.02),.105,ink,fore,24,.085); uv('Hand',(s*.51,-.015,.91),(.085,.075,.12),skin,hand)
            tube('Trousers upper',(s*.17,0,.73),(s*.18,0,.48),.105,blue,thigh,20,.085); tube('Trousers lower',(s*.18,0,.48),(s*.18,0,.14),.078,blue,shin,20,.06)
            uv('Lime leather shoe',(s*.18,-.07,.095),(.18,.28,.085),lime,foot); box('Rubber sole',(s*.18,-.08,.035),(.34,.48,.055),shoe,foot,.025)
        uv('Neck',(0,0,1.78),(.13,.13,.18),skin,'neck')
        uv('Face',(0,-.005,2.02),(.275,.255,.305),skin,'head')
        uv('Left ear',(-.275,-.015,2.0),(.07,.08,.105),skin2,'head'); uv('Right ear',(.275,-.015,2.0),(.07,.08,.105),skin2,'head')
        box('Hairline',(0,.0,2.245),(.45,.32,.13),black,'head',.075)
        uv('Beard',(0,-.19,1.88),(.205,.09,.13),darkbrown,'head')
        eyes('Face',0,-.235,2.055,.15,white,iris,black,size=.046)
        path('Left brow',[(-.11,-.252,2.12),(-.07,-.266,2.13),(-.025,-.252,2.12)],.012,darkbrown,'head'); path('Right brow',[(.025,-.252,2.12),(.07,-.266,2.13),(.11,-.252,2.12)],.012,darkbrown,'head')
        uv('Nose',(0,-.268,2.0),(.035,.045,.045),skin2,'head',20,12)
        path('Smile',[(-.065,-.258,1.97),(0,-.271,1.955),(.065,-.258,1.97)],.009,black,'head')
        box('Tiny red stripe',(-.23,-.231,1.72),(.09,.024,.023),red,'chest',.005); box('Badge ivory',(-.23,-.226,1.745),(.09,.022,.021),white,'chest',.005); box('Badge blue',(-.23,-.22,1.765),(.09,.022,.021),blue,'chest',.005)

    elif index==1:
        # Tailored bright sweater with visible knitted ribs, zip, collar and raised star.
        uv('Head',(0,0,2.03),(.28,.255,.29),skin2,'head')
        uv('Ear L',(-.27,-.01,2.03),(.065,.07,.09),skin2,'head'); uv('Ear R',(.27,-.01,2.03),(.065,.07,.09),skin2,'head')
        uv('Swept dark hair',(-.11,.005,2.25),(.25,.22,.115),ink,'head')
        for i in range(7):
            x=-.27+i*.085; z=2.26+(i%3)*.035
            tube('Silver hair strand',(x,.0,z),(x-.035,-.005,2.48+(i%2)*.045),.025,pale,'head',12,.004)
        box('Orange sweater body',(0,0,1.37),(.78,.43,.84),orange,'chest',.15)
        uv('High collar',(0,-.01,1.79),(.31,.24,.14),orange,'neck')
        box('Zip placket',(0,-.226,1.43),(.035,.025,.65),gold,'chest',.012)
        for z in [1.18,1.36,1.54]: uv('Zip tooth',(0,-.25,z),(.012,.012,.014),white,'chest',12,8)
        for s in [-1,1]:
            bone='upper_arm.L' if s<0 else 'upper_arm.R'; fore='forearm.L' if s<0 else 'forearm.R'; hand='hand.L' if s<0 else 'hand.R'; thigh='thigh.L' if s<0 else 'thigh.R'; shin='shin.L' if s<0 else 'shin.R'; foot='foot.L' if s<0 else 'foot.R'
            tube('Puffy sweater sleeve',(s*.34,0,1.62),(s*.45,0,1.24),.145,orange,bone,24,.12); uv('Elbow',(s*.45,0,1.24),(.12,.12,.12),orange,fore)
            tube('Ribbed sleeve cuff',(s*.45,0,1.22),(s*.49,0,1.02),.11,orange,fore,24,.09); uv('Hand',(s*.5,-.01,.94),(.085,.075,.1),skin2,hand)
            tube('Purple trousers',(s*.14,0,.88),(s*.16,0,.47),.13,purple,thigh,24,.09); tube('Purple lower leg',(s*.16,0,.47),(s*.16,0,.13),.07,purple,shin,20,.055)
            uv('Dark shoe',(s*.16,-.065,.08),(.14,.22,.07),shoe,foot)
        star('Raised scarlet star',.11,-.246,1.53,.205,red)
        eyes('Star sweater',0,-.225,2.06,.14,white,iris,black,size=.047)
        path('Left brow',[(-.12,-.242,2.13),(-.075,-.25,2.15),(-.025,-.242,2.14)],.013,darkbrown,'head'); path('Right brow',[(.025,-.242,2.14),(.075,-.25,2.15),(.12,-.242,2.13)],.013,darkbrown,'head')
        uv('Soft nose',(0,-.254,2.0),(.033,.035,.038),skin2,'head',20,12)
        path('Soft smile',[(-.055,-.24,1.96),(0,-.25,1.945),(.055,-.24,1.96)],.009,darkbrown,'head')

    elif index==2:
        # Friendly rounded square body; real joints remain legible under the simple silhouette.
        box('Leafy square body',(0,0,1.31),(.98,.49,.84),green,'chest',.22)
        box('Shorts',(0,.005,.91),(.53,.42,.18),material('Forest shorts',(.035,.24,.035),.76),'pelvis',.08)
        uv('Round head',(0,0,1.99),(.36,.315,.32),green,'head')
        for i in range(11):
            a=math.pi*(i+1)/12; length=.27+(i%3)*.07
            base=(math.cos(a)*.28,.005,2.13+math.sin(a)*.10); tip=(math.cos(a)*(.34+length*.4),.0,2.20+math.sin(a)*length)
            tube('Individual leaf quill',base,tip,.095,green,'head',9,.004)
        for s in [-1,1]:
            bone='upper_arm.L' if s<0 else 'upper_arm.R'; fore='forearm.L' if s<0 else 'forearm.R'; hand='hand.L' if s<0 else 'hand.R'; thigh='thigh.L' if s<0 else 'thigh.R'; shin='shin.L' if s<0 else 'shin.R'; foot='foot.L' if s<0 else 'foot.R'
            tube('Slim green upper arm',(s*.48,0,1.59),(s*.61,0,1.27),.075,green,bone,20,.065); tube('Soft green forearm',(s*.61,0,1.27),(s*.73,-.015,1.08),.06,green,fore,20,.045)
            uv('Yellow mitten',(s*.75,-.015,1.05),(.105,.105,.115),gold,hand)
            for k in range(3): tube('Mitten finger',(s*(.73+k*.025),-.08,1.05),(s*(.74+k*.04),-.12,1.0),.022,gold,hand,12,.006)
            tube('Green thigh',(s*.25,0,.88),(s*.25,0,.49),.065,green,thigh,18,.055); tube('Green calf',(s*.25,0,.49),(s*.25,0,.13),.05,green,shin,18,.04)
            uv('Rounded green shoe',(s*.27,-.08,.08),(.18,.25,.08),green,foot); box('Shoe sole',(s*.27,-.08,.033),(.34,.44,.05),shoe,foot,.02)
        eyes('Sprout',0,-.285,2.015,.205,white,iris,black,size=.085)
        path('Left brow',[(-.16,-.285,2.13),(-.1,-.305,2.15),(-.04,-.29,2.13)],.018,green,'head'); path('Right brow',[(.04,-.29,2.13),(.1,-.305,2.15),(.16,-.285,2.13)],.018,green,'head')
        uv('Button nose',(0,-.34,1.91),(.048,.04,.05),white,'head')
        path('Friendly smile',[(-.07,-.305,1.86),(0,-.32,1.84),(.07,-.305,1.86)],.012,black,'head')
        for x,z in [(-.22,1.98),(.22,1.98),(-.2,1.9),(.2,1.9)]: uv('Tiny freckle',(x,-.285,z),(.018,.012,.018),lime,'head',12,8)

    else:
        # Soft red creature with layered eye sockets, horns, teeth, knuckle pads and a curled tail.
        uv('Belly',(0,.0,1.18),(.43,.32,.58),red,'spine')
        uv('Head',(0,-.015,1.82),(.45,.345,.42),red,'head')
        uv('Belly patch',(0,-.275,1.18),(.27,.07,.38),material('Warm red belly',(.97,.14,.12),.66),'spine')
        for s in [-1,1]:
            bone='upper_arm.L' if s<0 else 'upper_arm.R'; fore='forearm.L' if s<0 else 'forearm.R'; hand='hand.L' if s<0 else 'hand.R'; thigh='thigh.L' if s<0 else 'thigh.R'; shin='shin.L' if s<0 else 'shin.R'; foot='foot.L' if s<0 else 'foot.R'
            tube('Rounded shoulder',(s*.30,0,1.54),(s*.48,0,1.27),.14,red,bone,24,.125); uv('Elbow',(s*.48,0,1.27),(.13,.13,.13),red,fore)
            tube('Long arm',(s*.48,0,1.27),(s*.58,-.015,1.04),.11,red,fore,24,.085); uv('Palm',(s*.6,-.015,1.0),(.12,.11,.13),red,hand)
            for f in range(3): tube('Little claw',(s*(.55+f*.045),-.07,1.01),(s*(.57+f*.05),-.105,.94),.03,gold,hand,12,.003)
            tube('Thick thigh',(s*.19,0,.77),(s*.22,0,.43),.11,red,thigh,20,.085); tube('Calf',(s*.22,0,.43),(s*.25,0,.14),.08,red,shin,20,.06)
            uv('Foot',(s*.28,-.085,.08),(.2,.25,.1),red,foot)
        for i,(x,z) in enumerate([(-.32,2.08),(-.12,2.17),(.13,2.18),(.34,2.08)]):
            tube('Curved imp horn',(x,0,z),(x+( -.06 if x<0 else .06),-.015,z+.24+(i%2)*.03),.105,red,'head',14,.004)
        eyes('Gremlin',.02,-.315,1.87,.22,white,iris,black,size=.105,look=.015)
        path('Angry brow L',[(-.16,-.315,2.0),(-.09,-.337,2.04),(-.02,-.325,2.015)],.03,red,'head'); path('Angry brow R',[(.06,-.325,2.015),(.13,-.337,2.04),(.2,-.315,2.0)],.03,red,'head')
        uv('Muzzle',(0,-.31,1.66),(.2,.09,.12),red,'head')
        path('Mischievous grin',[(-.15,-.378,1.68),(-.05,-.392,1.63),(.06,-.392,1.63),(.16,-.378,1.68)],.025,black,'head')
        for x in [-.1,0,.1]: tube('Ivory fang',(x,-.395,1.67),(x,-.405,1.59),.022,white,'head',12,.003)
        uv('Tail base',(0,.25,.82),(.12,.18,.14),red,'pelvis')
        path('Curled tail',[(0,.3,.82),(.26,.42,.7),(.42,.43,.88),(.38,.42,1.03)],.075,red,'pelvis')

    rig,mesh=make_rig_and_mesh(label); animate(rig)
    # Export both skin and NLA actions, preserving a clean rigged source per character.
    bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); mesh.select_set(True); bpy.context.view_layer.objects.active=rig
    files=['quiet-one','star-sweater','little-sprout','red-gremlin']; filename=files[index]
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT,filename+'.glb'),export_format='GLB',use_selection=True,export_animations=True,export_nla_strips=True,export_force_sampling=True,export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6)
    return filename

filenames=[]
for i in range(4): filenames.append(build_one(i))

# Make a review scene by importing the exact exported assets, with a designed studio setup.
clear(); PARTS.clear()
for i,name in enumerate(filenames):
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT,name+'.glb'))
    for obj in bpy.context.selected_objects:
        if obj.parent is None: obj.location.x+=(i-1.5)*2.0
floor_mat=material('Studio teal',(.025,.105,.12),.9)
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.04)); bpy.context.object.name='Studio floor'; bpy.context.object.data.materials.append(floor_mat)
for i in range(4):
    x=(i-1.5)*2.0; m=material('Pedestal '+str(i),(.045,.22,.205),.54,.08)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64,radius=.72,depth=.17,location=(x,0,-.15)); o=bpy.context.object; o.name='Avatar plinth'; o.data.materials.append(m); bevel=o.modifiers.new('Rounded edge','BEVEL'); bevel.width=.07; bevel.segments=4
scene=bpy.context.scene; scene.world.color=(.08,.08,.08); scene.world.use_nodes=True; scene.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.02,.045,.055,1); scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.55
def area(name,loc,power,size,color,target):
    bpy.ops.object.light_add(type='AREA',location=loc); o=bpy.context.object; o.name=name; o.data.energy=power; o.data.shape='DISK'; o.data.size=size; o.data.color=color; o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
area('Large cool key',(-4,-6,8),1350,7,(.72,.87,1),(0,0,1)); area('Warm fill',(5,-3,5),950,5,(1,.55,.3),(0,0,1)); area('Mint rim',(0,4,6),1700,5,(.2,1,.75),(0,0,1))
bpy.ops.object.camera_add(location=(0,-12,4.0)); cam=bpy.context.object; cam.name='Avatar lineup camera'; cam.rotation_euler=(Vector((0,0,1.18))-cam.location).to_track_quat('-Z','Y').to_euler(); cam.data.type='ORTHO'; cam.data.ortho_scale=9.0; scene.camera=cam
scene.render.engine='BLENDER_EEVEE'; scene.eevee.taa_render_samples=64; scene.render.resolution_x=1440; scene.render.resolution_y=820; scene.render.resolution_percentage=100; scene.render.image_settings.file_format='PNG'; scene.render.filepath=os.path.join(OUT,'podglad-postaci.png'); scene.view_settings.view_transform='AgX'; scene.render.image_settings.color_mode='RGBA'
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'spokojnama-postacie.blend'))
print('Created four weighted, animated avatar rigs, GLB exports and Blender 5.3 source scene.')

