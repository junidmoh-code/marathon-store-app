# Builds the Concrete TV scene and renders it. blender -b -P scene.py -- <on|off> <out.png> <scale%> <samples>
import bpy, json, math, sys, os, shutil
from mathutils import Vector
mode,out,pct,spp=sys.argv[sys.argv.index("--")+1:][:4]
D=os.path.dirname(os.path.abspath(__file__)); G=json.load(open(D+"/geom.json"))
ON=mode=="on"
FF=shutil.which("ffmpeg") or shutil.which("ffmpeg",path="/opt/homebrew/bin:/usr/local/bin") or sys.exit("Error: ffmpeg not found")
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene
yaw=math.radians(G["yaw"]); U=Vector((math.cos(yaw),math.sin(yaw),0)); N=Vector((-math.sin(yaw),math.cos(yaw),0)) # U along the front, N into the pillar
def P(p,u,v,d=0): return Vector((p["x"],p["z"],0))+U*u+N*d+Vector((0,0,v))
def link(o): S.collection.objects.link(o); return o
def concrete(name,base,rough=.82,bump=1.0,spec=.25,contrast=1.0,flat=1.0):
    m=bpy.data.materials.new(name); m.use_nodes=True; t=m.node_tree; n=t.nodes; L=t.links
    b=n["Principled BSDF"]; b.inputs["Roughness"].default_value=rough; b.inputs["Specular IOR Level"].default_value=spec
    geo0=n.new("ShaderNodeNewGeometry"); geo=n.new("ShaderNodeVectorMath"); geo.operation="MULTIPLY"; geo.inputs[1].default_value=(1,flat,1); L.new(geo0.outputs["Position"],geo.inputs[0]) # flat: a floor seen almost edge-on needs its grain drawn out, or it blurs to nothing
    def noise(s,det=6,r=.6):
        q=n.new("ShaderNodeTexNoise"); q.inputs["Scale"].default_value=s; q.inputs["Detail"].default_value=det; q.inputs["Roughness"].default_value=r; L.new(geo.outputs[0],q.inputs["Vector"]); return q.outputs["Fac"]
    def math_(op,a,c=None,clamp=False):
        q=n.new("ShaderNodeMath"); q.operation=op; q.use_clamp=clamp
        for i,x in enumerate((a,c)):
            if x is None: continue
            if isinstance(x,(int,float)): q.inputs[i].default_value=x
            else: L.new(x,q.inputs[i])
        return q.outputs[0]
    def rng(x,a,b_,c,d):
        q=n.new("ShaderNodeMapRange"); q.inputs[1].default_value=a;q.inputs[2].default_value=b_;q.inputs[3].default_value=c;q.inputs[4].default_value=d; L.new(x,q.inputs[0]); return q.outputs[0]
    big=noise(5,8,.62); mid=noise(38,6,.65); fine=noise(150,7,.74)
    vor=n.new("ShaderNodeTexVoronoi"); vor.inputs["Scale"].default_value=95; L.new(geo.outputs[0],vor.inputs["Vector"])
    sel=noise(30,2,.5)
    pore=math_("MULTIPLY",rng(vor.outputs["Distance"],.10,.19,1,0),rng(sel,.52,.60,0,1))
    c=contrast
    f=math_("ADD",math_("ADD",rng(big,.3,.7,-.24*c,.24*c),rng(mid,.3,.7,-.26*c,.26*c)),rng(fine,.32,.68,-.55*c,.55*c))
    f=math_("SUBTRACT",math_("ADD",f,1.0),math_("MULTIPLY",pore,.55))
    mul=n.new("ShaderNodeVectorMath"); mul.operation="SCALE"; mul.inputs[0].default_value=base; L.new(f,mul.inputs["Scale"]); L.new(mul.outputs[0],b.inputs["Base Color"])
    h=math_("SUBTRACT",math_("ADD",math_("MULTIPLY",fine,1.1),math_("MULTIPLY",mid,.75)),math_("MULTIPLY",pore,.9))
    bp=n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value=.55*bump; bp.inputs["Distance"].default_value=.014; L.new(h,bp.inputs["Height"]); L.new(bp.outputs[0],b.inputs["Normal"])
    return m
def emit(name,col,s):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree.nodes; n.clear(); e=n.new("ShaderNodeEmission"); e.inputs[0].default_value=(*col,1); e.inputs[1].default_value=s
    o=n.new("ShaderNodeOutputMaterial"); m.node_tree.links.new(e.outputs[0],o.inputs[0]); return m
def prism(name,pts,p,d0,d1,mat):
    # pts: outline (u,v) counter-clockwise, extruded from depth d0 to d1
    k=len(pts); vs=[P(p,u,v,d0) for u,v in pts]+[P(p,u,v,d1) for u,v in pts]
    fs=[tuple(range(k)),tuple(range(2*k-1,k-1,-1))]+[(i,i+k,(i+1)%k+k,(i+1)%k) for i in range(k)]
    me=bpy.data.meshes.new(name); me.from_pydata(vs,[],fs); me.update()
    import bmesh; bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
    o=link(bpy.data.objects.new(name,me)); 
    if mat: me.materials.append(mat)
    return o
def rect(a,b,c,d): return [(a,c),(b,c),(b,d),(a,d)]
def bevel(o,w,seg=3):
    m=o.modifiers.new("b","BEVEL"); m.width=w; m.segments=seg; m.limit_method="ANGLE"; m.angle_limit=math.radians(40); m.harden_normals=False
CON=concrete("con",(.134,.1125,.0985),bump=1.9); RECESS=concrete("recess",(.044,.038,.034),contrast=.8)
SLAB_A=concrete("slabA",(.208,.147,.103),bump=.9,contrast=.62); SLAB_W=concrete("slabW",(.70,.62,.54),bump=.6,contrast=.55)
FLOOR=concrete("floor",(.085,.073,.063),rough=.30,bump=2.2,spec=1.0,contrast=2.4,flat=.07); WALL=concrete("wall",(.041,.035,.032),bump=.6)
def area(loc,target,size,power,col,tall=None):
    l=bpy.data.lights.new("a","AREA"); l.size=size; l.shape="RECTANGLE"; l.size_y=tall or size; l.energy=power; l.color=col; o=link(bpy.data.objects.new("a",l)); o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat("-Z","Y").to_euler(); o.visible_camera=False; o.visible_glossy=False; return o
AMB=(1,.36,.045); WHT=(1,.73,.47)
BODY={}
font=bpy.data.fonts.load(D+"/inter/extras/ttf/Inter-SemiBold.ttf")
LAB=emit("label",(1,.90,.78),.80)
for p in G["pillars"]:
    a,b=p["win"]; top=p["top"]; r=.036
    o=BODY[p["id"]]=prism(p["id"],rect(0,p["w"],0,p["h"]),p,0,1.4 if p["id"]=="incoming" else G["depth"],CON)
    arc=lambda cu,cv,s,e:[(cu+r*math.cos(t),cv+r*math.sin(t)) for t in [math.radians(s+(e-s)*i/14) for i in range(15)]]
    cut=prism("cut",[(a,-.05),(b,-.05)]+arc(b-r,top-r,0,90)+arc(a+r,top-r,90,180),p,-.1,G["recess"],RECESS)
    m=o.modifiers.new("c","BOOLEAN"); m.object=cut; m.solver="EXACT"; m.material_mode="TRANSFER"; cut.hide_render=True; bevel(o,.0045)
    # label and its line
    cu=bpy.data.curves.new("t","FONT"); cu.body=p["label"]; cu.font=font; cu.size={"incoming":.054,"ready":.059,"oos":.0605}[p["id"]]; cu.space_character={"incoming":1.62,"ready":1.72,"oos":1.66}[p["id"]]; cu.align_x="CENTER"; cu.extrude=.0006
    t=link(bpy.data.objects.new("t",cu)); mid=(a+b)/2
    lv=top+(.098 if p["id"]!="oos" else .092); t.location=P(p,mid+.004,lv,-.001); t.rotation_euler=(math.radians(90),0,yaw); cu.materials.append(LAB)
    wide=lambda w,c:c
    ulw={"incoming":.052,"ready":.058,"oos":.062}[p["id"]]
    ul=prism("ul",rect(mid-ulw,mid+ulw,top+.054,top+.0605),p,-.0012,.002,emit("ul",(1,.50,.19) if p["id"]=="incoming" else (1,.72,.47),1.18))
    # the thin light on the floor under the window
    lit=ON; col=AMB if p["id"]=="incoming" else WHT
    s={"incoming":7,"ready":8,"oos":6}[p["id"]] if lit else 1.2
    prism("fl",rect(a+.002,b-.002,.0,.0036),p,.002,.005,emit("fl",(1,.43,.09) if p["id"]=="incoming" else (1,.74,.46),(1.9 if ON else .28)*(1 if p["id"]!="oos" else .8)))
    h_=prism("fh",rect(a+.0,b-.0,.004,.010),p,-.030,-.026,emit("fh",col,s*3.0)); h_.visible_camera=False; h_.visible_glossy=False
    prism("fl2",rect(.0,p["w"],.0,.0014),p,-.006,-.004,emit("fl2",col,(.55 if ON else .12)))
    edge=emit("edge",(.62,.51,.42),.55); n=edge.node_tree.nodes; L=edge.node_tree.links; e=[x for x in n if x.type=="EMISSION"][0]
    g_=n.new("ShaderNodeNewGeometry"); q=n.new("ShaderNodeTexNoise"); q.inputs["Scale"].default_value=60; q.inputs["Detail"].default_value=8; q.inputs["Roughness"].default_value=.75; L.new(g_.outputs["Position"],q.inputs["Vector"])
    mr=n.new("ShaderNodeMapRange"); mr.inputs[1].default_value=.42; mr.inputs[2].default_value=.70; mr.inputs[3].default_value=.05; mr.inputs[4].default_value=.80; L.new(q.outputs["Fac"],mr.inputs[0]); L.new(mr.outputs[0],e.inputs[1])
    prism("et",rect(.001,p["w"]-.001,p["h"]-.0022,p["h"]-.0002),p,-.0004,.001,edge)
    prism("ev",rect(.0002,.0011,.0,p["h"]-.002),p,-.0004,.001,edge)
    if ON and p["slab"]:
        A=p["id"]=="incoming"; v0,v1=p["slab"]; s0,s1=p["su"]
        so=prism("slab_"+p["id"],rect(s0,s1,v0,v1),p,-.020,.045,SLAB_A if A else SLAB_W); bevel(so,.0095,5)
        # the slab's lit edge: a soft fall of light measured from the mock-up, from inside the edge (below 0) outwards; (distance, colour)
        fall=[(-.0052,(.20,.088,.030)),(-.0030,(.42,.18,.048)),(-.0008,(.80,.40,.115)),(.0010,(1.0,.64,.22)),(.0028,(.86,.40,.075)),(.0050,(.52,.19,.018)),(.0080,(.33,.085,.004))] if A else [(-.0052,(.50,.39,.29)),(-.0030,(.66,.53,.41)),(-.0008,(.86,.72,.56)),(.0010,(1.0,.89,.74)),(.0028,(.82,.66,.49)),(.0050,(.50,.36,.24)),(.0080,(.27,.18,.11))]
        def at(x):
            x=min(max(x,fall[0][0]),fall[-1][0])
            for (x0,c0),(x1,c1) in zip(fall,fall[1:]):
                if x<=x1: f=(x-x0)/(x1-x0); return tuple(a+(b-a)*f for a,b in zip(c0,c1))
        def ring(o0,o1,d,m,sides):
            if "l" in sides: prism("glow",rect(s0-o1,s0-o0,v0-min(o1,.0030),v1+min(o1,.0030)),p,d,d+.0004,m)
            if "r" in sides: prism("glow",rect(s1+o0,s1+o1,v0-o1,v1+o1),p,d,d+.0004,m)
            if "t" in sides: prism("glow",rect(s0-o0,s1+o0,v1+o0,v1+o1),p,d,d+.0004,m)
            if "b" in sides: prism("glow",rect(s0-o0,s1+o0,v0-o1,v0-o0),p,d,d+.0004,m)
        st_=.0006; x=-.0052
        while x<.0080:
            sides="ltrb" if x<.0030 else "l" if x<.0080 else ""
            ring(x,x+st_,-.0212,emit("glow",at(x+st_/2),1.0),sides); x+=st_
        # the light itself: strips the camera does not see, beside, above and below the slab
        hm=emit("hid",AMB if A else WHT,(105 if A else 44)); vm=emit("hid2",AMB if A else WHT,(7 if A else 10))
        for q_,d_,m_ in ((rect(s0-.012,s0-.006,v0+.0,v1-.0),-.042,hm),(rect(s1+.006,s1+.012,v0+.0,v1-.0),-.042,hm),(rect(s0+.01,s1-.01,v1+.006,v1+.011),.034,vm),(rect(s0+.01,s1-.01,v0-.011,v0-.006),.034,vm)):
            h_=prism("hid",q_,p,d_-.004,d_,m_); h_.visible_camera=False; h_.visible_glossy=False; q9=bpy.data.collections.new("h9"); q9.objects.link(BODY[p["id"]]); h_.light_linking.receiver_collection=q9
        # the window's own edges catch the light, from a little above the slab down to the floor
        a0,b0=p["win"]; em=emit("arris",AMB if A else WHT,.95 if A else .75); hv=emit("hv",AMB if A else WHT,9 if A else 4)
        for k_ in range(24):
            y0=(v1+.10)*k_/24; y1=(v1+.10)*(k_+1)/24; ym=(y0+y1)/2; near=max(0,1-max(0,max(v0-ym,ym-v1))/.16); st=.10+.62*near*near+.45*max(0,1-ym/.10)
            if ym>v1: st=.72*near*near
            em=emit("ar",AMB if A else WHT,st*(1 if A else .8))
            for x0,x1 in ((a0-.0011,a0+.0003),(b0-.0003,b0+.0011)): prism("ar",rect(x0,x1,y0,y1),p,-.0006,.001,em)
        for x0 in (a0,b0):
            h_=prism("hv",rect(x0-.002,x0+.002,.0,v1+.06),p,-.020,-.016,hv); h_.visible_camera=False; h_.visible_glossy=False; q8=bpy.data.collections.new("h8"); q8.objects.link(BODY[p["id"]]); h_.light_linking.receiver_collection=q8
        # a soft light on the slab's face only
        col_=bpy.data.collections.new("rc_"+p["id"]); col_.objects.link(so)
        m_=P(p,(s0+s1)/2,(v0+v1)/2,-.45)+Vector((0,0,.20)); al=area(m_,P(p,(s0+s1)/2,(v0+v1)/2),.35,1.35 if A else 1.9,(1,.66,.38) if A else (1,.85,.70)); al.light_linking.receiver_collection=col_
# floor and back wall
def plane(vs,mat):
    me=bpy.data.meshes.new("pl"); me.from_pydata(vs,[],[(0,1,2,3)]); me.materials.append(mat); link(bpy.data.objects.new("pl",me))
plane([(-4,.3,0),(4,.3,0),(4,8,0),(-4,8,0)],FLOOR); plane([(-4,5.6,-.1),(4,5.6,-.1),(4,5.6,4),(-4,5.6,4)],WALL)
for p in G["pillars"]:
    c=P(p,0,.62,0) # each side face is lit near its front edge and falls away to the back
    l_=area(c-U*.30+N*.03+Vector((0,0,.06)),c+N*.05,.16,2.5,(1,.855,.73),.85); q=bpy.data.collections.new("sd"+p["id"]); q.objects.link(BODY[p["id"]]); l_.light_linking.receiver_collection=q
area((-1.0,.6,2.6),(-.5,4,.5),1.2,33,(1,.855,.73)); area((1.5,.8,2.7),(1.0,4.2,.5),1.2,46,(1,.855,.73))      # soft front fill
area((.5,5.2,2.6),(.2,4.0,1.0),1.2,16,(1,.86,.74))    # from behind: the bright top edges
W=bpy.data.worlds.new("w"); S.world=W; W.use_nodes=True; W.node_tree.nodes["Background"].inputs[0].default_value=(.010,.009,.008,1)
cam=bpy.data.cameras.new("c"); co=link(bpy.data.objects.new("c",cam)); co.location=(0,0,G["hc"]); co.rotation_euler=(math.radians(90),0,0)
cam.sensor_width=36; cam.lens=36*G["f"]/1920; cam.shift_y=(G["horizon"]-540)/1920; S.camera=co
R=S.render; R.engine="CYCLES"; R.resolution_x=3840; R.resolution_y=2160; R.resolution_percentage=int(pct); R.filepath=out
R.image_settings.file_format="PNG"; R.image_settings.color_depth="16"
C=S.cycles; C.samples=int(spp); C.use_adaptive_sampling=True; C.adaptive_threshold=.01; C.use_denoising=True; C.denoiser="OPENIMAGEDENOISE"; C.max_bounces=6; C.sample_clamp_indirect=4
S.view_settings.view_transform="Standard"
pr=bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type="METAL"; pr.get_devices()
for d in pr.devices: d.use=d.type=="METAL"
C.device="GPU"
R.image_settings.file_format="OPEN_EXR"; R.image_settings.color_depth="16"; exr=out+".exr"; R.filepath=exr
bpy.ops.render.render(write_still=True)
import numpy as np, subprocess
im=bpy.data.images.load(exr); w,h=im.size; a=np.empty(w*h*4,np.float32); im.pixels.foreach_get(a); a=a.reshape(h,w,4)[::-1,:,:3].copy()
k=w/1920
def blur(x,s): # separable gaussian by FFT, padded with black
    y=x; 
    for ax in (0,1):
        n=y.shape[ax]+int(8*s); f=np.fft.rfftfreq(n); g=np.exp(-2*(np.pi*f*s)**2); sh=[1,1]; sh[ax]=-1
        y=np.take(np.fft.irfft(np.fft.rfft(y,n,axis=ax)*g.reshape(sh),n,axis=ax),range(x.shape[ax]),axis=ax)
    return y.astype(np.float32)
pk=a.max(2,keepdims=True); m=np.clip((pk-.86)/.14,0,1)
src=a*m
for c in range(3):
    x=src[...,c]; a[...,c]+=.34*blur(x,3*k)+.62*blur(x,11*k)+.95*blur(x,34*k)
a=np.clip(a,0,1); g=np.where(a<=.0031308,a*12.92,1.055*np.power(np.maximum(a,1e-9),1/2.4)-.055)
rs=np.random.default_rng(7); g=g+rs.normal(0,.55/255,(h,w,1)) # a whisper of grain so the dark never bands
b=(np.clip(g,0,1)*65535).astype("<u2").tobytes()
subprocess.run([FF,"-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb48le","-s",f"{w}x{h}","-i","-",out],input=b,check=True); os.remove(exr)
