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
def ramp(stops,x):
    x=min(max(x,stops[0][0]),stops[-1][0])
    for (x0,c0),(x1,c1) in zip(stops,stops[1:]):
        if x<=x1: f=(x-x0)/(x1-x0); return [a+(b-a)*f for a,b in zip(c0,c1)]
def mist(name,grid):
    # drawn light: rows of (position, (r,g,b,alpha)); seen by the camera only, it lights nothing
    n,m=len(grid),len(grid[0]); me=bpy.data.meshes.new(name); me.from_pydata([q[0] for w_ in grid for q in w_],[],[(i*m+j,i*m+j+1,(i+1)*m+j+1,(i+1)*m+j) for i in range(n-1) for j in range(m-1)])
    ca=me.color_attributes.new("Lit","FLOAT_COLOR","POINT"); ca.data.foreach_set("color",[v for w_ in grid for q in w_ for v in q[1]])
    mt=bpy.data.materials.new(name); mt.use_nodes=True; nn=mt.node_tree.nodes; nn.clear(); L=mt.node_tree.links
    at=nn.new("ShaderNodeAttribute"); at.attribute_name="Lit"; e=nn.new("ShaderNodeEmission"); t=nn.new("ShaderNodeBsdfTransparent"); mx=nn.new("ShaderNodeMixShader"); o_=nn.new("ShaderNodeOutputMaterial")
    L.new(at.outputs["Color"],e.inputs[0]); L.new(at.outputs["Alpha"],mx.inputs[0]); L.new(t.outputs[0],mx.inputs[1]); L.new(e.outputs[0],mx.inputs[2]); L.new(mx.outputs[0],o_.inputs[0])
    me.materials.append(mt); o=link(bpy.data.objects.new(name,me)); o.visible_diffuse=o.visible_glossy=o.visible_shadow=o.visible_transmission=False; return o
def rounded(a,b,c,d,q,k=7):
    # outline (u,v,normal u,normal v), counter-clockwise from the bottom right corner
    out=[]
    for cu,cv,s_ in ((b-q,c+q,-90),(b-q,d-q,0),(a+q,d-q,90),(a+q,c+q,180)):
        for i in range(k+1): t=math.radians(s_+90*i/k); out.append((cu+q*math.cos(t),cv+q*math.sin(t),math.cos(t),math.sin(t)))
    return out
import random; RND=random.Random(5)
def worn(p,line,side,wide,col):
    # a pillar's edge: a soft, chipped, uneven line of light. line(t) -> (u,v), side = direction across it
    n=700; walk=.5; rows=[]; hi=[RND.random() for _ in range(n+1)]
    for i in range(n+1):
        walk=min(1,max(.12,walk+RND.uniform(-.10,.10))); chip=.45 if hi[i]>.93 else 1; a=(.30+.70*walk)*chip; w=wide*(.65+.6*walk); u,v=line(i/n)
        rows.append([(P(p,u+side[0]*w*k,v+side[1]*w*k,-.0008),(*col,a*f)) for k,f in ((-.10,0),(.12,.85),(.38,.62),(.70,.22),(1.15,0))])
    mist("worn",rows)
def bevel(o,w,seg=3):
    m=o.modifiers.new("b","BEVEL"); m.width=w; m.segments=seg; m.limit_method="ANGLE"; m.angle_limit=math.radians(40); m.harden_normals=False
CON=concrete("con",(.134,.1125,.0985),bump=1.9); RECESS=concrete("recess",(.044,.038,.034),contrast=.8); RECESS_O=concrete("recessO",(.118,.103,.091),bump=1.2); INNER=concrete("inner",(.185,.156,.136),bump=1.5)
SLAB_A=concrete("slabA",(.205,.150,.108),bump=1.9,contrast=.62); SLAB_W=concrete("slabW",(.60,.525,.45),bump=1.2,contrast=.34)
FLOOR=concrete("floor",(.085,.073,.063),rough=.30,bump=2.2,spec=1.0,contrast=2.4,flat=.07); WALL=concrete("wall",(.020,.0175,.016),bump=.6)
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
    cut=prism("cut",[(a,-.05),(b,-.05)]+arc(b-r,top-r,0,90)+arc(a+r,top-r,90,180),p,-.1,G["recess"],None); cut.data.materials.append(RECESS_O if p["id"]=="oos" else RECESS); cut.data.materials.append(INNER)
    for f_ in cut.data.polygons: f_.material_index=0 if abs(f_.normal.dot(N))>.9 else 1
    m=o.modifiers.new("c","BOOLEAN"); m.object=cut; m.solver="EXACT"; m.material_mode="TRANSFER"; cut.hide_render=True; bevel(o,.0045)
    # label and its line
    cu=bpy.data.curves.new("t","FONT"); cu.body=p["label"]; cu.font=font; cu.size={"incoming":.054,"ready":.059,"oos":.0605}[p["id"]]; cu.space_character={"incoming":1.62,"ready":1.72,"oos":1.66}[p["id"]]; cu.align_x="CENTER"; cu.extrude=.0006
    t=link(bpy.data.objects.new("t",cu)); mid=(a+b)/2
    lv=top+(.098 if p["id"]!="oos" else .092); t.location=P(p,mid+.004,lv,-.001); t.rotation_euler=(math.radians(90),0,yaw); cu.materials.append(LAB)
    wide=lambda w,c:c
    ulw={"incoming":.056,"ready":.061,"oos":.066}[p["id"]]
    ul=prism("ul",rect(mid-ulw,mid+ulw,top+.054,top+.0605),p,-.0012,.002,emit("ul",(1,.62,.34) if p["id"]=="incoming" else (1,.72,.47),1.18))
    # the thin light on the floor under the window
    lit=ON; col=AMB if p["id"]=="incoming" else WHT
    s={"incoming":7,"ready":8,"oos":6}[p["id"]] if lit else 1.2
    prism("fl",rect(a+.002,b-.002,.0,.0036),p,.002,.005,emit("fl",(1,.43,.09) if p["id"]=="incoming" else (1,.74,.46),(1.9 if ON else .28)*(1 if p["id"]!="oos" else .8)))
    h_=prism("fh",rect(a+.0,b-.0,.004,.010),p,-.030,-.026,emit("fh",col,s*3.0)); h_.visible_camera=False; h_.visible_glossy=False
    prism("fl2",rect(.0,p["w"],.0,.0014),p,-.006,-.004,emit("fl2",col,(.55 if ON else .12)))
    EC=(.50,.40,.33); worn(p,lambda t:(t*p["w"],p["h"]),(0,-1),.0052,EC); worn(p,lambda t:(0,t*p["h"]),(1,0),.0042,EC)
    if ON: # the light on the floor in front of the window, drawn out towards us
        tint=(1.5,.72,.24) if p["id"]=="incoming" else (1.35,1.02,.72); base=1.0 if p["id"]=="incoming" else .85 if p["id"]=="ready" else .5; walk=.5; rows=[]
        for i in range(161):
            walk=min(1,max(.1,walk+RND.uniform(-.28,.28))); q=P(p,a-.03+(b-a+.06)*i/160,0,-.004); e_=min(1,i/14,(160-i)/14); c_=Vector((0,0,0))
            rows.append([((q*(1-t)+c_*t)+Vector((0,0,.0004)),(*tint,base*e_*(.35+.65*walk)*f)) for t,f in ((0,1),(.04,.62),(.10,.36),(.20,.16),(.34,.05),(.5,0))])
        mist("streak",rows)
    if ON and p["slab"]:
        A=p["id"]=="incoming"; v0,v1=p["slab"]; s0,s1=p["su"]
        RD=.0085; RO=rounded(s0,s1,v0,v1,RD)
        CH=.0125; RI_=rounded(s0+CH,s1-CH,v0+CH*.8,v1-CH*.8,.003); k_=len(RO) # a thick block: its front is set in by a slanted edge all round
        vs=[P(p,q[0],q[1],-.0215) for q in RI_]+[P(p,q[0],q[1],-.0115) for q in RO]+[P(p,q[0],q[1],.045) for q in RO]
        me=bpy.data.meshes.new("slab"); me.from_pydata(vs,[],[tuple(range(k_)),tuple(range(3*k_-1,2*k_-1,-1))]+[(r_*k_+i,(r_+1)*k_+i,(r_+1)*k_+(i+1)%k_,r_*k_+(i+1)%k_) for r_ in (0,1) for i in range(k_)]); me.update()
        import bmesh; bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
        so=link(bpy.data.objects.new("slab_"+p["id"],me)); me.materials.append(SLAB_A if A else SLAB_W); bevel(so,.0016,2)
        # its edges in the light behind it, measured from the mock-up: (distance out, (r,g,b,alpha)) — wide on the left where the gap is seen, a thin line along top and bottom, hardly any on the right
        if A: LE=[(-.0080,(.40,.19,.055,0)),(-.0045,(.52,.22,.055,.45)),(-.0015,(.88,.43,.125,.95)),(.0006,(1,.60,.20,1)),(.0026,(.92,.36,.055,1)),(.0055,(.64,.20,.014,1)),(.0100,(.46,.125,.006,.95)),(.0150,(.30,.07,.003,.9))]
        else: LE=[(-.0080,(.62,.50,.38,0)),(-.0045,(.62,.51,.39,.4)),(-.0015,(.80,.67,.53,.9)),(.0004,(1,.90,.76,1)),(.0020,(.70,.55,.40,1)),(.0050,(.42,.31,.21,1)),(.0095,(.36,.25,.165,.95)),(.0136,(.25,.17,.11,.9))]
        TB=[(-.0032,(*LE[2][1][:3],0)),(-.0010,(*LE[2][1][:3],.55)),(.0004,(*LE[3][1][:3],1)),(.0019,(*LE[3][1][:3],.95)),(.0032,(*LE[4][1][:3],.75)),(.0056,(*LE[5][1][:3],.42)),(.0100,(*LE[6][1][:3],.16)),(.0170,(*LE[7][1][:3],0))]
        RI=[(-.0040,(*LE[1][1][:3],0)),(-.0008,(*LE[1][1][:3],.16)),(.0006,(*LE[4][1][:3],.40)),(.0030,(*LE[5][1][:3],.55)),(.0148,(*LE[6][1][:3],.55))]
        def edge_(q,o_):
            wl,wr,wt=max(0,-q[2])**2,max(0,q[2])**2,q[3]**2; top_=(.75 if A else .5) if q[3]>0 else 1; cs=[(w_,ramp(R_,o_)) for w_,R_ in ((wl,LE),(wr,RI),(wt*top_,TB))]; al=sum(w_*c[3] for w_,c in cs); 
            return (*[sum(w_*c[3]*c[k] for w_,c in cs)/max(al,1e-6) for k in range(3)],al)
        OFF=[-.0080+.0004*k for k in range(63)]
        mist("edge",[[(P(p,q[0]+q[2]*o_,q[1]+q[3]*o_,-.0118 if o_<=.0004 else -.0118+min(.0118,(o_-.0004)*4)),edge_(q,o_)) for o_ in OFF] for q in RO+RO[:1]])
        # the light itself: strips the camera does not see, beside, above and below the slab
        hm=emit("hid",AMB if A else WHT,(100 if A else 30)); vm=emit("hid2",AMB if A else WHT,(6 if A else 8)); gm_=emit("gap",AMB if A else WHT,(26 if A else 16))
        for q_,d_,m_ in ((rect(s0-.012,s0-.006,v0+.0,v1-.0),-.042,hm),(rect(s1+.006,s1+.012,v0+.0,v1-.0),-.042,hm),(rect(s1+.002,s1+.004,v0-.01,v1+.01),.040,gm_),(rect(a+.003,a+.005,v0-.01,v1+.01),.040,gm_),(rect(s0+.01,s1-.01,v1+.006,v1+.011),.034,vm),(rect(s0+.01,s1-.01,v0-.011,v0-.006),.034,vm)):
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
        e1=area(P(p,s0-.30,(v0+v1)/2,-.10),P(p,s0,(v0+v1)/2,-.016),.10,(3.0 if A else .9),(1,.62,.30) if A else (1,.86,.70),.30); e1.light_linking.receiver_collection=col_ # the left slanted edge
        e2=area(P(p,(s0+s1)/2,v1+.30,-.09),P(p,(s0+s1)/2,v1,-.016),.40,(3.4 if A else .45),(1,.62,.32) if A else (1,.88,.74),.10); e2.light_linking.receiver_collection=col_ # the top one
# floor and back wall
def plane(vs,mat):
    me=bpy.data.meshes.new("pl"); me.from_pydata(vs,[],[(0,1,2,3)]); me.materials.append(mat); link(bpy.data.objects.new("pl",me))
plane([(-4,.3,0),(4,.3,0),(4,8,0),(-4,8,0)],FLOOR); plane([(-4,5.6,-.1),(4,5.6,-.1),(4,5.6,4),(-4,5.6,4)],WALL)
for p in G["pillars"]:
    c=P(p,0,.76,0) # each side face is lit near its front edge and falls away to the back
    l_=area(c-U*.30+N*.03+Vector((0,0,.06)),c+N*.05,.13,{"incoming":5.2,"ready":3.4,"oos":2.5}[p["id"]],(1,.87,.76),.40); q=bpy.data.collections.new("sd"+p["id"]); q.objects.link(BODY[p["id"]]); l_.light_linking.receiver_collection=q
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
