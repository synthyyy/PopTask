'use strict';

const DRAG_DEFORMATION_CONFIG = {
  focus: 1,
  speed: 1.3,
  softness: .90, // 圧縮のしやすさ
  lateralStretch: 0, // 押し込みに対する横への伸び（0で無効）
  compressionShrink: .5, // 逃げ場がないときの全体の縮み
  minRadiusRatio: .15, // 最小半径比
  maxRadiusRatio: 1.55, // 最大半径比
  deformationResponse: 0.75, // 60fpsでの変形追従率
  recoveryResponse: 0.1, // 60fpsでの復元率
  growthPerFrame: 0.8, // 60fpsでの半径の最大回復量（px）
  releaseMobility: .12, // 戻れずにいる輪郭の変形量を移動に使う割合
};

const REBOUND_CONFIG = {
  restoringForceMultiplier: 2,
  restitution: .86,
  inertiaDurationMs: 3000, // 半径80pxの反発後の慣性。大きいほど短くする
  flexAmplitude: .2, // 最大振幅（半径比）
  flexDurationMs: 1500, // 強い衝突で撓みが続く時間
  flexDamping: 1.7, // 大きいほど早く減衰
  flexOscillationMin: 1.7,
  flexOscillationMax: 2.4,
};

// Simulation coordinates are pixels on the main canvas and isotropic bottle
// units in the expanded view. Only positions need the rx/ry conversion.
const bubblePhysics = (() => {
  const N = 48, TAU = 2*Math.PI;
  const dirs = Array.from({length:N}, (_,k) => [Math.cos(TAU*k/N), Math.sin(TAU*k/N)]);
  const dentLimit = .80, bulgeLimit = .10;
  const correction = .8, maxPasses = 3, recoveryStiffness = .035;
  const contactGapMs = 180;
  // Times are in 60 Hz steps. Slide speed is relative to normal propulsion.
  const unstick = {waitMs:2500, tolerancePx:2, routeSteps:96, recentContactMs:360, slide:.65, pressure:.075};
  const circle = new Float64Array(dirs.flat());
  const compliance = [1.5, 1.2, .9]; // Small (including edit), medium, large.
  const impactSpeedScale = 1.5;
  const impactDepthScale = .14;
  const lerp = (a,b,t) => a+(b-a)*t;
  const sample = (values,s) => s < .5 ? lerp(values[0],values[1],2*s) : lerp(values[1],values[2],2*s-1);
  const clamp = (x,low,high) => Math.max(low,Math.min(high,x));

  function start(b) {
    const angle = Math.random()*TAU;
    b.motion = {
      x:Math.cos(angle), y:Math.sin(angle), turn:0, next:0, target:0, squeezeX:0, squeezeY:0,
      active:false, resistance:0, hit:new Float32Array(N), spring:new Float32Array(N),
      clock:0, contacts:new WeakMap(), walls:new Map(),
      base:new Float64Array(N).fill(1), impact:0, flex:null,
      blocked:0, slideX:0, slideY:0,
      profile:new Float32Array(N), load:new Float32Array(N),
      outline:circle, n:circle.length, radius:1, left:1, right:1, top:1, bottom:1,
    };
    b.shape.fill(1);
    return b.motion;
  }

  function drift(b,dt,speed,unit,rx,ry) {
    const m=b.motion;
    // The setting controls propulsion only. Direction changes have their own
    // clock, and drag momentum is integrated separately by the caller.
    m.speed ??= speed;
    m.speed = lerp(m.speed,speed,1-Math.exp(-.115*dt));
    if (Math.abs(m.speed-speed)<.001) m.speed=speed;
    m.propulsion=unit*(.23-.09*m.size)*m.speed;
    if (!m.speed || m.escape) return;
    m.next-=dt;
    if (m.next<=0) {
      m.target=(Math.random()-.5)*.018;
      m.next=45+Math.random()*135;
    }
    m.turn=lerp(m.turn,m.target,1-Math.exp(-.035*dt));
    let turn=m.turn;
    if (m.route) {
      const [x,y]=m.route;
      const delta=Math.atan2(m.x*y-m.y*x,m.x*x+m.y*y);
      turn+=clamp(delta*.12,-.055,.055);
      m.routeTime-=dt;
      if (m.routeTime<=0) m.route=null;
    }
    const angle=turn*dt, cos=Math.cos(angle), sin=Math.sin(angle);
    const x=m.x*cos-m.y*sin, y=m.y*cos+m.x*sin;
    const length=Math.sqrt(x*x+y*y);
    m.x=x/length;
    m.y=y/length;
    const step=m.propulsion*dt;
    b.x+=m.x*step*rx;
    b.y+=m.y*step*ry;
  }

  // Speed in display pixels per simulation step and depth relative to radius.
  function strength(closing,depth,r,unit) {
    return 1-Math.exp(-Math.max(0,closing)/(impactSpeedScale*unit)-depth/Math.max(impactDepthScale*r,unit));
  }

  // A rotating pair of coefficients per axis carries displacement and
  // quadrature. New impacts change only quadrature, never current shape.
  function excite(m,x,y,impact) {
    const cfg=REBOUND_CONFIG;
    // Make light impacts readable through the contour without adding velocity.
    const amplitude=cfg.flexAmplitude*lerp(impact,Math.sqrt(impact),.4);
    const duration=cfg.flexDurationMs*(.35+.65*impact);
    if (amplitude<.0001 || duration<=0) return;
    const f=m.flex ??= {x:0,y:0,u:0,v:0,left:0};
    f.u-=amplitude*(x*x-y*y);
    f.v-=amplitude*2*x*y;
    const limit=Math.max(1,Math.hypot(f.u,f.v)/cfg.flexAmplitude);
    f.u/=limit; f.v/=limit;
    if (duration>=f.left) {
      f.left=f.duration=duration;
      f.cycles=lerp(cfg.flexOscillationMin,cfg.flexOscillationMax,impact);
    }
  }

  function advanceFlex(m,ms) {
    const f=m.flex;
    if (ms>=f.left) { m.flex=null; return; }
    const step=ms/f.duration, angle=TAU*f.cycles*step;
    const tail=f.duration*.15;
    const fade=Math.min(tail,f.left-ms)/Math.min(tail,f.left);
    const decay=Math.exp(-REBOUND_CONFIG.flexDamping*step)*fade;
    const cos=Math.cos(angle)*decay, sin=Math.sin(angle)*decay;
    const {x,y,u,v}=f;
    f.x=x*cos+u*sin; f.u=u*cos-x*sin;
    f.y=y*cos+v*sin; f.v=v*cos-y*sin;
    f.left-=ms;
  }

  // Resolve the full ring's stress into an oriented squeeze/stretch. Doubling
  // the angle combines opposite contacts and cancels perpendicular ones.
  // Reserve an 11px core for the pencil inside the 20px edit bubble.
  const editCore = .55;
  function deform(b,dt) {
    const m=b.motion, ease=1.28*(b.tuning?.compliance ?? sample(compliance,m.size));
    if (m.flex) advanceFlex(m,dt*16.7);
    // Release the local dent first so the alternating axes remain visible.
    const decay=Math.exp(-lerp(.23,.135,m.impact)*dt);
    const recovery=recoveryStiffness*lerp(1.25,.85,m.impact);
    m.impact*=Math.exp(-.025*dt);
    let xx=0,xy=0,remaining=0;
    for (let k=0;k<N;k++) {
      const hit=m.hit[k], load=hit*ease;
      remaining=Math.max(remaining,hit);
      m.hit[k]=hit<.00001 ? 0 : hit*decay*(hit<.005 ? decay : 1);
      m.load[k]=load;
      const axis=dirs[2*k%N];
      xx+=load*axis[0];
      xy+=load*axis[1];
    }
    // Let the local impact lead the whole-ring squeeze by a few frames.
    // Two shared coefficients keep the response independent of contact count.
    const factor=4.6/Math.sqrt(N*N+190*(xx*xx+xy*xy));
    const follow=1-Math.exp(-.32*dt);
    m.squeezeX=lerp(m.squeezeX,xx*factor,follow);
    m.squeezeY=lerp(m.squeezeY,xy*factor,follow);
    if (Math.abs(m.squeezeX)<1e-6) m.squeezeX=0;
    if (Math.abs(m.squeezeY)<1e-6) m.squeezeY=0;
    let deformed=0;
    for (let k=0;k<N;k++) {
      const axis=dirs[2*k%N];
      const stress=m.squeezeX*axis[0]+m.squeezeY*axis[1];
      const load=m.load[k];
      const squeeze=.64*load+stress;
      const r=squeeze ? 1-dentLimit*Math.tanh(squeeze/dentLimit) : 1;
      m.profile[k]=r;
      deformed+=r*r;
    }
    // One area correction for the whole ring. Couple neighboring points so
    // pressure and recovery spread without sharp corners or clipped flats.
    const scale=Math.sqrt(N/deformed);
    const damping=Math.exp(-.245*dt);
    for (let k=0;k<N;k++) {
      const prev=(k+N-1)%N,next=(k+1)%N;
      const r=m.profile[k];
      const smooth=r+.19*(m.profile[prev]+m.profile[next]-2*r);
      const raw=smooth*scale;
      const target=raw>1 ? 1+bulgeLimit*Math.tanh((raw-1)/bulgeLimit) : raw;
      const tension=m.base[prev]+m.base[next]-2*m.base[k];
      // Ease into compression and its lateral bulge, keep recovery responsive.
      const delta=target-m.base[k];
      const stiffness=delta*(target-1)>0 ? .019 : recovery;
      m.spring[k]=m.spring[k]*damping+(delta*stiffness+tension*.011)*dt;
    }
    for (let k=0;k<N;k++) {
      const next=m.base[k]+clamp(m.spring[k],-.04,.04)*dt;
      m.base[k]=clamp(next,b.edit ? editCore : 1-dentLimit,1+bulgeLimit);
      if (m.base[k]!==next) m.spring[k]=0;
      let radius=m.base[k];
      if (m.flex) {
        const axis=dirs[2*k%N];
        const offset=m.flex.x*axis[0]+m.flex.y*axis[1];
        const room=offset>0 ? 1+bulgeLimit-radius : radius-(1-dentLimit);
        if (room>0) radius+=room*Math.tanh(offset/room);
      }
      b.shape[k]=radius;
      remaining=Math.max(remaining,Math.abs(next-1),Math.abs(m.spring[k]));
    }
    if (!m.flex && remaining<.0001 && Math.abs(m.squeezeX)+Math.abs(m.squeezeY)<.0001) {
      m.active=false;
      m.impact=0;
      m.base.fill(1);
      m.squeezeX=m.squeezeY=0;
      m.spring.fill(0);
      m.hit.fill(0);
      b.shape.fill(1);
    }
  }

  // Sample the same midpoint quadratic arcs as the canvas, including the
  // arc midpoint instead of the control vertex outside the painted edge.
  function outline(b) {
    const m=b.motion, p=m.detail ??= new Float64Array(4*N);
    m.outline=p;
    let n=0, radius=0, left=0, right=0, top=0, bottom=0;
    for (let k=0;k<N;k++) {
      const prev=(k+N-1)%N, next=(k+1)%N;
      const r=b.shape[k], x=dirs[k][0]*r, y=dirs[k][1]*r;
      const ax=dirs[prev][0]*b.shape[prev], ay=dirs[prev][1]*b.shape[prev];
      const bx=dirs[next][0]*b.shape[next], by=dirs[next][1]*b.shape[next];
      const x0=(ax+x)/2, y0=(ay+y)/2;
      const xm=(ax+6*x+bx)/8, ym=(ay+6*y+by)/8;
      p[n++]=x0; p[n++]=y0;
      p[n++]=xm; p[n++]=ym;
      radius=Math.max(radius,r);
      left=Math.max(left,-x0,-xm); right=Math.max(right,x0,xm);
      top=Math.max(top,-y0,-ym); bottom=Math.max(bottom,y0,ym);
    }
    m.n=n; m.radius=radius; m.left=left; m.right=right; m.top=top; m.bottom=bottom;
  }

  // Project onto the center line. Compare facing segments at the same
  // transverse coordinate, so a smaller bubble can nest inside a curved dent.
  const first=new Float64Array(4*N), second=new Float64Array(4*N);
  function project(b,x,y,p) {
    const m=b.motion, q=m.outline;
    let max=0;
    for (let k=0;k<m.n;k+=2) {
      const u=q[k]*b.r, v=q[k+1]*b.r;
      p[k]=u*x+v*y;
      p[k+1]=v*x-u*y;
      max=Math.max(max,p[k]);
    }
    return max;
  }
  // For a circle facing a deformed bubble, maximize the segment's reach
  // plus the circle's half chord. No polygon approximation of the circle.
  function circleSpan(b,x,y,r,d) {
    if (project(b,x,y,first)+r<=d) return 0;
    let reach=0;
    for (let i=0,prev=b.motion.n-2;i<b.motion.n;prev=i,i+=2) {
      const lo=first[prev+1], hi=first[i+1];
      const u=first[prev], v=first[i];
      if (hi<=lo || lo>r || hi< -r || Math.max(u,v)+r<=d) continue;
      const slope=(v-u)/(hi-lo);
      const t=clamp(r*slope/Math.sqrt(1+slope*slope),lo,hi);
      reach=Math.max(reach,u+(t-lo)*slope+Math.sqrt(Math.max(0,r*r-t*t)));
    }
    return reach;
  }
  function span(a,b,x,y,d) {
    if (a.motion.outline===circle) {
      return b.motion.outline===circle ? a.r+b.r : circleSpan(b,-x,-y,a.r,d);
    }
    if (b.motion.outline===circle) return circleSpan(a,x,y,b.r,d);
    const right=project(a,x,y,first), left=project(b,-x,-y,second);
    if (right+left<=d) return 0;
    let reach=0;
    for (let i=0,prev=a.motion.n-2;i<a.motion.n;prev=i,i+=2) {
      const lo=first[prev+1], hi=first[i+1];
      const u=first[prev], v=first[i];
      if (hi<=lo || Math.max(u,v)+left<=d) continue;
      for (let j=0,last=b.motion.n-2;j<b.motion.n;last=j,j+=2) {
        const low=-second[j+1], high=-second[last+1];
        if (high<=low || high<lo || low>hi) continue;
        const start=Math.max(lo,low), end=Math.min(hi,high);
        const w=second[j], z=second[last];
        const slopeA=(v-u)/(hi-lo), slopeB=(z-w)/(high-low);
        const t=slopeA+slopeB>0?end:start;
        reach=Math.max(reach,u+(t-lo)*slopeA+w+(t-low)*slopeB);
      }
    }
    return reach;
  }

  function steer(m,x,y) {
    if (m.route) return;
    const inward=m.x*x+m.y*y;
    if (inward>0) {
      m.x-=2*inward*x;
      m.y-=2*inward*y;
    }
  }

  // Convert the dent facing the contact into an equivalent spring speed.
  // Use a single energy budget: the impact and dent describe the same hit.
  function dent(b,x,y) {
    if (!b.motion.active) return 0;
    const k=(Math.round(Math.atan2(y,x)*N/TAU)+N)%N;
    return Math.max(0,1-b.motion.base[k])*b.r;
  }

  function releaseSpeed(closing,compression,dragged,impact,unit) {
    const spring=Math.sqrt(recoveryStiffness*REBOUND_CONFIG.restoringForceMultiplier)*compression;
    const coefficient=REBOUND_CONFIG.restitution;
    const speed=coefficient*Math.max(dragged ? closing*.25 : closing,spring);
    if (dragged) return speed*lerp(.65,1,impact);
    // Lab presets above unity can still simulate boosted collisions. Limit
    // added energy to slow contacts so repeated impacts cannot run away.
    if (coefficient>1) {
      const floor=(coefficient-1)*3*unit;
      return Math.max(floor,Math.min(speed,Math.max(closing,unit)));
    }
    // A compressed film can return some energy, but never more than
    // the incoming normal speed. Keep light hits visible without a speed floor.
    return Math.min(closing*(coefficient+(1-coefficient)*.5),speed);
  }

  // Replace the normal component, keeping tangential motion. Subtract the
  // already redirected drift so that it cannot add a second bounce.
  function setNormal(b,x,y,target) {
    const m=b.motion;
    if (m.pinned || b.edit || m.mini) return;
    const delta=target-(m.vx*x+m.vy*y);
    m.vx+=delta*x; m.vy+=delta*y;
    if (m.flow) {
      const normal=m.flow.x*x+m.flow.y*y;
      m.flow.x-=normal*x;
      m.flow.y-=normal*y;
    }
    if (b.glide) {
      const normal=b.glide.x*x+b.glide.y*y;
      b.glide.x-=normal*x; b.glide.y-=normal*y;
    }
    const v=m.recoil, decay=v ? (v.remaining/v.duration)**2 : 0;
    let vx=v ? v.x*decay : 0, vy=v ? v.y*decay : 0;
    const normal=target-(m.propulsion || 0)*(m.x*x+m.y*y)-(vx*x+vy*y);
    vx+=normal*x; vy+=normal*y;
    const duration=REBOUND_CONFIG.inertiaDurationMs*clamp(1-(b.r/m.unit-80)/375,.8,1.2)/16.7;
    m.recoil={x:vx,y:vy,remaining:duration,duration};
  }

  function trackContact(b,x,y,depth) {
    const m=b.motion;
    if (m.mini || m.pressed || m.pinned || b.edit || !m.propulsion) return;
    if (depth>m.contactDepth) {
      m.contactDepth=depth;
      m.touchAt=m.clock;
      m.normalX=x; m.normalY=y;
    }
    // Use the existing damped film response without starting another bounce.
    if (m.sliding && !m.soft) imprint(b,x,y,unstick.pressure*m.yielding,0);
  }

  function reflect(b,x,y,depth) {
    const m=b.motion, closing=m.vx*x+m.vy*y;
    // A constraint pass may push a neighbor into a wall. Resolve its
    // position only; it did not arrive with a new impact velocity.
    if (m.correcting || m.escape) return;
    trackContact(b,x,y,depth);
    const side=Math.abs(x)>Math.abs(y) ? (x>0?0:1) : (y>0?2:3);
    const resting=m.clock-(m.walls.get(side) ?? -Infinity)<contactGapMs;
    m.walls.set(side,m.clock);
    if (m.pressed) return;
    const strike=closing>0 && !resting && !m.pressed && !m.soft;
    const impact=strike ? strength(closing,depth,b.r,m.unit) : depth/(2*Math.max(b.r,m.unit));
    imprint(b,x,y,impact,strike?closing:0);
    steer(m,x,y);
    if (closing>0 && !b.fresh && !m.mini && !m.pinned && (strike || !m.route)) {
      setNormal(b,x,y,strike && !m.flow ? -releaseSpeed(closing,dent(b,x,y),false,impact,m.unit) : 0);
    }
  }

  function coast(b,dt,rx,ry) {
    const m=b.motion, v=m.recoil;
    if (!v) return;
    const t=v.remaining/v.duration;
    v.remaining=Math.max(0,v.remaining-dt);
    const end=v.remaining/v.duration;
    const step=v.duration*(t*t*t-end*end*end)/3;
    b.x+=v.x*rx*step;
    b.y+=v.y*ry*step;
    if (!v.remaining) m.recoil=null;
  }

  function contact(a,b,x,y,distance,depth) {
    const ma=a.motion, mb=b.motion;
    trackContact(a,x,y,depth);
    trackContact(b,-x,-y,depth);
    // Drag contacts only separate centers. Remember them so lifting the
    // pointer does not turn an existing contact into a new impact.
    if (ma.pressed || mb.pressed || ma.escape || mb.escape) {
      ma.contacts.set(mb,ma.clock);
      mb.contacts.set(ma,mb.clock);
      return;
    }
    const va=ma.vx*x+ma.vy*y, vb=mb.vx*x+mb.vy*y;
    const closing=va-vb;
    if (!ma.pinned) steer(ma,x,y);
    if (!mb.pinned) steer(mb,-x,-y);
    if (ma.mini || a.edit) return;
    // The edit control is appended last. Its film yields without recoil.
    if (b.edit) {
      imprint(b,-x,-y,strength(closing,depth,b.r,mb.unit),0);
      return;
    }
    // Keep contact history per pair, independent of task order. Recovery
    // can briefly open a gap without the bubbles actually flying apart.
    const last=ma.contacts.get(mb);
    const resting=last!==undefined && ma.clock-last<contactGapMs;
    ma.contacts.set(mb,ma.clock);
    mb.contacts.set(ma,mb.clock);
    const strike=closing>0 && !resting && !ma.pressed && !mb.pressed && !ma.soft && !mb.soft;
    // Use a low-gain pressure response for residual overlap. Never feed
    // solver corrections back into the oscillator.
    const impact=strike ? strength(closing,depth,Math.min(a.r,b.r),ma.unit)
      : Math.min(1,2*depth/(a.r+b.r));
    imprint(a,x,y,impact,strike?closing:0);
    imprint(b,-x,-y,impact,strike?closing:0);
    if (closing<=0 || a.fresh || b.fresh || (!strike && (ma.route || mb.route))) return;
    const dragged=(ma.pinned && va>0) || (mb.pinned && vb<0);
    const compression=Math.max(dent(a,x,y)+dent(b,-x,-y),dragged ? a.r+b.r-distance : 0);
    const outgoing=strike && !ma.flow && !mb.flow ? releaseSpeed(closing,compression,dragged,impact,ma.unit) : 0;
    if (ma.pinned || mb.pinned) {
      // The pointer's constrained displacement is not a free-body velocity.
      // Transfer only the released motion, with a bound for fast swipes.
      const push=dragged ? Math.min(outgoing,.065*Math.min(a.r,b.r)) : outgoing;
      if (ma.pinned) setNormal(b,x,y,Math.max(vb,push));
      else setNormal(a,x,y,Math.min(va,-push));
    } else {
      const share=b.r/(a.r+b.r);
      const impulse=closing+outgoing;
      setNormal(a,x,y,va-impulse*share);
      setNormal(b,x,y,vb+impulse*(1-share));
    }
  }

  // Keep a short-lived imprint of real contact, even after the solver has
  // separated the contours. Repeated constraint passes must not add force.
  function imprint(b,x,y,impact,closing) {
    if (!b.r || b.motion.mini || b.motion.pressed || b.motion.soft || impact<.0001) return;
    b.motion.active=true;
    b.motion.impact=Math.max(b.motion.impact,impact);
    if (closing>0) excite(b.motion,x,y,impact);
    const load=.72*impact;
    const hit=b.motion.hit;
    for (let k=0;k<N;k++) {
      const dot=dirs[k][0]*x+dirs[k][1]*y;
      if (dot>0) {
        const lobe=dot**(b.tuning ?? DRAG_DEFORMATION_CONFIG).focus;
        hit[k]=Math.max(hit[k],load*lobe*(.75+.25*lobe));
      }
    }
  }

  // Couple the local dent to a damped oscillation without adding recoil.
  // Drag and escape contours already have their own recovery path.
  function ripple(b,x,y,strength) {
    const m=b.motion;
    if (!b.r || m.mini || m.pressed || m.soft) return;
    imprint(b,x,y,.20*strength,0);
    excite(m,x,y,.32*strength);
  }

  // The left and right sides of bottlePath are mirror images. Tabulate the
  // shoulder cubic and the rounded base once in the same 100-unit viewBox.
  const resolution=40;
  function wallCurve(width,point) {
    const table=new Float64Array(width*resolution+1);
    for (let i=0;i<table.length;i++) {
      let lo=0,hi=1;
      for (let j=0;j<22;j++) {
        const t=(lo+hi)/2;
        if (point(t)[0]<i/resolution) lo=t;
        else hi=t;
      }
      table[i]=point((lo+hi)/2)[1];
    }
    return table;
  }
  const shoulders=wallCurve(25,t=>[25*t*t*(3-2*t),34-33*t+33*t*t-20*t*t*t]);
  const baseCurve=wallCurve(10,t=>[10*t*t,88+8*t*(2-t)]);

  const dragSpeed = 1.75;
  function travelLimit(b,unit,dt,dragging=false) {
    return (dragging ? 18*unit*dragSpeed : Math.min(18*unit,b.r*.16+2*unit))*dt;
  }

  function dragStep(b,unit,dt) {
    return travelLimit(b,unit,dt,true)/(1+2*b.motion.resistance);
  }

  function drag(group,box,dt,dragTarget) {
    const {rx,ry,unit} = box;
    // Use the same screen-space speed for every radius. Resolve long drags in
    // short steps so the pointer cannot jump a small bubble through a neighbor.
    const {b,x,y} = dragTarget;
    const distance = Math.hypot((x-b.x)/rx,(y-b.y)/ry);
    const travel = Math.min(distance,dragStep(b,unit,dt));
    const steps = clamp(Math.ceil(travel/Math.max(4*unit,b.r*.35)),1,6);
    for (let i=0;i<steps;i++) {
      const dx=(x-b.x)/rx, dy=(y-b.y)/ry;
      const safe = b.motion.soft ? b.r*b.motion.narrowest*.5 : b.r*.5;
      const step = Math.min(1,Math.min(travel/steps,safe)/(Math.hypot(dx,dy)||1));
      b.x+=dx*rx*step;
      b.y+=dy*ry*step;
      solve(group,box,dt/steps,false);
    }
  }

  function curveContact(b,box) {
    const {rx,ry}=box, m=b.motion;
    const top=b.y-m.top*b.r*ry, bottom=b.y+m.bottom*b.r*ry;
    if (top>=34 && bottom<=88) return;
    const upper=top<34;
    const lower=bottom>88;
    // Project the deepest offending contour point onto the curved wall.
    // Include edge midpoints near the concave shoulder.
    for (let pass=0;pass<maxPasses;pass++) {
      let depth=0,nx=0,ny=0;
      const p=m.outline;
      for (let i=0;i<m.n;i+=2) {
        const next=(i+2)%m.n;
        const px=b.x+p[i]*b.r*rx, py=b.y+p[i+1]*b.r*ry;
        if ((!upper || py>=34) && (!lower || py<=88)) continue;
        for (let sample=0;sample<(py<34?2:1);sample++) {
          const x=sample ? (px+b.x+p[next]*b.r*rx)/2 : px;
          const y=sample ? (py+b.y+p[next+1]*b.r*ry)/2 : py;
          const curve=y<34?shoulders:baseCurve;
          const index=(Math.min(x,100-x)-5)*resolution;
          if (index>=curve.length-1) continue;
          const k=Math.max(0,Math.floor(index));
          const delta=curve[k+1]-curve[k];
          const boundary=curve[k]+delta*Math.max(0,index-k);
          const gap=(y<34 ? boundary-y : y-boundary)/ry + box.inset;
          if (gap<=depth) continue;
          const slope=Math.min(12,Math.abs(delta)*resolution*rx/ry);
          const norm=1/Math.sqrt(1+slope*slope);
          if (gap*norm>depth) {
            depth=gap*norm;
            nx=(x<50?-1:1)*slope*norm;
            ny=(y<34?-1:1)*norm;
          }
        }
      }
      if (depth<=0) break;
      reflect(b,nx,ny,depth);
      b.x-=nx*depth*rx;
      b.y-=ny*depth*ry;
    }
  }

  function contain(b,box) {
    const {rx,ry}=box, m=b.motion, x=b.x, y=b.y;
    const l=box.left+b.r*m.left*rx, r=box.right-b.r*m.right*rx;
    const t=box.top+b.r*m.top*ry, u=box.bottom-b.r*m.bottom*ry;
    // Bound total correction across all passes, not just a single iteration.
    // Deep contacts must not push a chain of centers across the scene at once.
    if (m.travel && m.lastX!==undefined) {
      const dx=(x-m.lastX)/rx, dy=(y-m.lastY)/ry;
      const d2=dx*dx+dy*dy;
      if (d2>m.travel*m.travel) {
        const fraction=m.travel/Math.sqrt(d2);
        b.x=m.lastX+dx*rx*fraction;
        b.y=m.lastY+dy*ry*fraction;
      }
    }
    if (b.x<l) reflect(b,-1,0,(l-b.x)/rx);
    if (b.x>r) reflect(b,1,0,(b.x-r)/rx);
    if (b.y<t) reflect(b,0,-1,(t-b.y)/ry);
    if (b.y>u) reflect(b,0,1,(b.y-u)/ry);
    b.x=clamp(b.x,l,r); b.y=clamp(b.y,t,u);
    if (box.bottle) {
      curveContact(b,box);
      b.x=clamp(b.x,l,r); b.y=clamp(b.y,t,u);
    }
    if (box.corner && b!==box.fixed) {
      box.corner(b);
      b.x=clamp(b.x,l,r); b.y=clamp(b.y,t,u);
    }
    return Math.max(Math.abs(x-b.x)/rx,Math.abs(y-b.y)/ry);
  }

  // Resolve along the contact normal, allowing motion tangent to a wall.
  // If one axis runs out of room, redistribute the remaining correction.
  function separate(a,b,x,y,depth,box) {
    const {rx,ry}=box, ma=a.motion, mb=b.motion;
    const ax=Math.max(0,x>0 ? (a.x-box.left)/rx-a.r*ma.left : (box.right-a.x)/rx-a.r*ma.right);
    const ay=Math.max(0,y>0 ? (a.y-box.top)/ry-a.r*ma.top : (box.bottom-a.y)/ry-a.r*ma.bottom);
    const bx=Math.max(0,x>0 ? (box.right-b.x)/rx-b.r*mb.right : (b.x-box.left)/rx-b.r*mb.left);
    const by=Math.max(0,y>0 ? (box.bottom-b.y)/ry-b.r*mb.bottom : (b.y-box.top)/ry-b.r*mb.top);
    const u=Math.abs(x), v=Math.abs(y);
    // Inverse area favors the larger bubble. A pointer pushing into a
    // crowded group yields first, instead of driving through the group.
    const wa=b.r*b.r*(ma.pinned && !ma.pressed?12:1);
    // The edit control yields freely during drags, but has priority on its way home.
    const wb=b.edit && !box.dragging ? .5*wa : a.r*a.r*(mb.pinned && !mb.pressed?12:1);
    const scale=depth/(wa+wb || 1);
    let da=Math.min(ax,scale*wa*u), ea=Math.min(ay,scale*wa*v);
    let db=Math.min(bx,scale*wb*u), eb=Math.min(by,scale*wb*v);
    const left=depth-u*(da+db)-v*(ea+eb);
    if (left>1e-6) {
      const free=u*u*((ax>da?wa:0)+(bx>db?wb:0))+v*v*((ay>ea?wa:0)+(by>eb?wb:0));
      const extra=free ? Math.min(left/free,3*depth/Math.max(wa,wb)) : 0;
      da=Math.min(ax,da+extra*wa*u); ea=Math.min(ay,ea+extra*wa*v);
      db=Math.min(bx,db+extra*wb*u); eb=Math.min(by,eb+extra*wb*v);
    }
    a.x-=Math.sign(x)*rx*da; a.y-=Math.sign(y)*ry*ea;
    b.x+=Math.sign(x)*rx*db; b.y+=Math.sign(y)*ry*eb;
  }

  // All task bubbles use drag contacts. Only allocate contour work to
  // bubbles already deformed or actually under pressure.
  function beginSoftContour(b) {
    const m=b.motion;
    m.blocked=0;
    m.slideX=m.slideY=0;
    m.soft=m.active=true;
    m.shrink=0;
    m.load.fill(0);
    m.profile.fill(0);
    m.flex=null;
    m.impact=m.squeezeX=m.squeezeY=0;
    m.spring.fill(0);
  }

  function press(b,x,y,compression) {
    if (!b.motion.direct || compression<=0) return;
    const cfg=b.tuning ?? DRAG_DEFORMATION_CONFIG, m=b.motion;
    if (!m.soft) beginSoftContour(b);
    const ratio=Math.max(b.edit ? editCore : cfg.minRadiusRatio,1-cfg.softness*compression*m.support);
    m.shrink=Math.max(m.shrink,(1-ratio)*cfg.compressionShrink);
    const pressure=1/(ratio*ratio)-1;
    for (let k=0;k<N;k++) {
      const dot=dirs[k][0]*x+dirs[k][1]*y;
      if (dot>0) m.load[k]=Math.max(m.load[k],pressure*dot**cfg.focus);
      m.profile[k]=Math.max(m.profile[k],(1-ratio)*(1-dot*dot));
    }
  }

  // Use available travel before converting the rest of the push into
  // compression. Moving the neighbor here does not inject recoil velocity.
  function pushAside(b,x,y,depth,box) {
    const {rx,ry}=box, m=b.motion;
    const dx=x>0 ? (box.right-b.x)/rx-b.r*m.right : (b.x-box.left)/rx-b.r*m.left;
    const dy=y>0 ? (box.bottom-b.y)/ry-b.r*m.bottom : (b.y-box.top)/ry-b.r*m.top;
    const step=Math.max(0,Math.min(depth*.8,m.travel || depth,
      x ? dx/Math.abs(x) : Infinity,y ? dy/Math.abs(y) : Infinity));
    b.x+=x*rx*step;
    b.y+=y*ry*step;
    return step;
  }

  function collectPressure(group,box,dt) {
    const {rx,ry,fixed}=box;
    // Start on actual contact. Once loaded, use rest radii so the dent
    // itself cannot switch pressure off and on while the pointer is still.
    for (const b of group) {
      const dx=(b.x-fixed.x)/rx, dy=(b.y-fixed.y)/ry;
      const d=Math.hypot(dx,dy), depth=b.r+fixed.r-d;
      const m=b.motion;
      const continuing=m.dragSource===fixed;
      m.direct=b===fixed || (depth>0 && (continuing || !d ||
        span(fixed,b,dx/d,dy/d,d)>d));
      m.dragSource=m.direct ? fixed : null;
      // Ease in secondary loads from walls and neighboring bubbles.
      const ramp=(continuing ? m.support : 0)+.12*dt;
      m.support=b===fixed ? 1 : Math.min(ramp,clamp(depth/Math.max(box.unit,b.r*.25),0,1));
    }
    for (let i=0;i<group.length;i++) {
      const a=group[i];
      const m=a.motion, r=a.r;
      if (!r) continue;
      press(a,-1,0,1-(a.x-box.left)/(rx*r));
      press(a,1,0,1-(box.right-a.x)/(rx*r));
      press(a,0,-1,1-(a.y-box.top)/(ry*r));
      press(a,0,1,1-(box.bottom-a.y)/(ry*r));
      for (let j=i+1;j<group.length;j++) {
        const b=group[j];
        if (!b.r || (!m.direct && !b.motion.direct)) continue;
        const dx=(b.x-a.x)/rx, dy=(b.y-a.y)/ry;
        const reach=r+b.r;
        if (dx*dx+dy*dy>=reach*reach) continue;
        const d=Math.hypot(dx,dy), x=d?dx/d:1, y=d?dy/d:0;
        const overlap=span(a,b,x,y,d)-d;
        const moved=overlap<=0 ? 0 : b.edit || m.pinned ? pushAside(b,x,y,overlap,box)
          : b.motion.pinned ? pushAside(a,-x,-y,overlap,box) : 0;
        const compression=(Math.max(overlap,reach-d)-moved)/reach;
        if (!b.edit) press(a,x,y,compression);
        press(b,-x,-y,compression);
      }
    }
  }

  // Limit only the outward part of the profile. A nearby surface can
  // block stretching, but cannot create a dent until there is contact.
  function freeStretch(b,group,box) {
    const m=b.motion, r=b.r, {rx,ry}=box;
    const cfg=b.tuning ?? DRAG_DEFORMATION_CONFIG;
    const max=Math.min(cfg.maxRadiusRatio,1+cfg.lateralStretch*(1-cfg.minRadiusRatio));
    for (let k=0;k<N;k++) {
      const [x,y]=dirs[k];
      const horizontal=x>0 ? box.right-b.x : b.x-box.left;
      const vertical=y>0 ? box.bottom-b.y : b.y-box.top;
      m.hit[k]=Math.max(1,Math.min(max,horizontal/(rx*r*Math.abs(x)||1e-9),
        vertical/(ry*r*Math.abs(y)||1e-9)));
    }
    for (const other of group) {
      if (other===b) continue;
      const x=(other.x-b.x)/rx,y=(other.y-b.y)/ry;
      const reach=max*r+other.motion.radius*other.r;
      if (x*x+y*y>=reach*reach) continue;
      const d=Math.hypot(x,y)||1;
      const gap=Math.max(r,d-other.r*other.motion.radius);
      for (let k=0;k<N;k++) {
        const projection=(dirs[k][0]*x+dirs[k][1]*y)*r/d;
        if (projection>0) m.hit[k]=Math.min(m.hit[k],gap/projection);
      }
    }
  }

  function dragContour(b,dt,group,box) {
    const m=b.motion, cfg=b.tuning ?? DRAG_DEFORMATION_CONFIG;
    const follow=1-(1-cfg.deformationResponse)**dt;
    const recover=1-(1-cfg.recoveryResponse)**dt;
    const growth=cfg.growthPerFrame*box.unit*dt/Math.max(b.r,box.unit);
    const loaded=m.pressed && m.direct;
    if (loaded) {
      if (cfg.lateralStretch) freeStretch(b,group,box);
      else m.hit.fill(1);
      for (let k=0;k<N;k++) {
        const stretch=Math.min(m.hit[k]-1,m.profile[k]*cfg.lateralStretch);
        const free=1+stretch-m.shrink;
        m.hit[k]=Math.max(cfg.minRadiusRatio,free/Math.sqrt(1+m.load[k]*free*free));
      }
    }
    let remaining=0, narrowest=1;
    for (let k=0;k<N;k++) {
      const target=loaded ? (m.hit[(k+N-1)%N]+2*m.hit[k]+m.hit[(k+1)%N])*.25 : 1;
      const old=b.shape[k];
      if (!loaded) m.profile[k]=old;
      const response=Math.abs(target-1)>Math.abs(old-1) || (target<1 && old>1) ? follow : recover;
      const r=Math.max(b.edit ? editCore : 0,Math.min(old+growth,lerp(old,target,response)));
      b.shape[k]=m.base[k]=r;
      narrowest=Math.min(narrowest,r);
      remaining=Math.max(remaining,Math.abs(r-1));
    }
    m.narrowest=narrowest;
    if (remaining<.0001) {
      m.active=m.soft=false;
      m.hit.fill(0);
      m.base.fill(1);
      b.shape.fill(1);
    }
  }

  function clearance(b,group,box,px,py) {
    const {rx,ry,deckCorner}=box;
    let gap=Math.min((px-box.left)/rx,(box.right-px)/rx,
      (py-box.top)/ry,(box.bottom-py)/ry);
    if (deckCorner) {
      const dx=Math.max(0,deckCorner.cornerX-px)/rx;
      const dy=Math.max(0,deckCorner.cornerY-py)/ry;
      gap=Math.min(gap,Math.hypot(dx,dy));
    }
    for (const o of group) {
      if (o===b) continue;
      const dx=(px-o.x)/rx, dy=(py-o.y)/ry;
      gap=Math.min(gap,Math.sqrt(dx*dx+dy*dy)-o.r);
    }
    return gap-b.r;
  }

  // Sample open space only when the progress check detects a stall.
  // Weight each direction by the room available for this bubble's radius.
  function openSpaceBias(b,group,box) {
    const {left,right,top,bottom,rx,ry,unit}=box;
    const width=(right-left)/rx, height=(bottom-top)/ry;
    const step=Math.max(width,height)/10;
    const cols=clamp(Math.round(width/step),3,10);
    const rows=clamp(Math.round(height/step),3,10);
    let vx=0, vy=0, total=0;
    for (let i=0;i<cols;i++) for (let j=0;j<rows;j++) {
      const px=left+(i+.5)*(right-left)/cols;
      const py=top+(j+.5)*(bottom-top)/rows;
      const dx=(px-b.x)/rx, dy=(py-b.y)/ry, d=Math.hypot(dx,dy);
      if (d<=b.r) continue;
      const gap=clearance(b,group,box,px,py);
      const weight=clamp(1+gap/Math.max(b.r,unit),0,1.5)**3;
      vx+=weight*dx/d;
      vy+=weight*dy/d;
      total+=weight;
    }
    return total ? [vx/total,vy/total] : [0,0];
  }

  // With opposing contacts the normal forces can cancel. Probe a short
  // distance in 12 directions and slide toward the least obstructed one.
  function openDirection(b,group,box,biasX,biasY,normal=null,stalled=false) {
    const {rx,ry,unit}=box;
    const probe=Math.min(b.r*.5,32*unit);
    const size=clamp(b.r/(100*unit),0,1);
    const ahead=Math.max(probe,Math.min(1.5*b.r,112*unit));
    if (stalled) {
      const [vx,vy]=openSpaceBias(b,group,box);
      const pull=.55+.65*size;
      biasX+=pull*vx;
      biasY+=pull*vy;
    }
    let best=-Infinity, direction=dirs[0];
    for (let k=0;k<N;k+=4) {
      const [x,y]=dirs[k];
      const gap=clearance(b,group,box,b.x+probe*x*rx,b.y+probe*y*ry);
      const across=normal ? normal.normalX*x+normal.normalY*y : 0;
      let score=gap+probe*(biasX*x+biasY*y-.65*across*across);
      if (stalled) {
        // A distant opening should not outweigh an immediate obstruction.
        const far=clearance(b,group,box,b.x+ahead*x*rx,b.y+ahead*y*ry);
        score+=(.25+.5*size)*clamp(far,-probe,probe);
      }
      if (score>best) { best=score; direction=dirs[k]; }
    }
    return direction;
  }

  // Rank only the connected cluster around the stalled task, in screen order.
  function startEscape(stalled,group,box) {
    const {rx,ry,unit}=box;
    const cluster=new Set([stalled]);
    for (const a of cluster) {
      if (a.motion.escape) return true;
      for (const o of group) {
        if (cluster.has(o) || o.edit || o.fresh || !o.r) continue;
        const gap=Math.hypot((o.x-a.x)/rx,(o.y-a.y)/ry)-a.r-o.r;
        if (gap<=Math.max(3*unit,.08*Math.min(a.r,o.r))) cluster.add(o);
      }
    }
    if (cluster.size<2) return false;
    const ordered=[...cluster].sort((a,b)=>a.y-b.y || a.x-b.x);
    let chosen, route, best=-Infinity, waiting=false;
    for (let i=Math.floor((ordered.length-1)/2);i<=Math.floor(ordered.length/2);i++) {
      const candidate=ordered[i], motion=candidate.motion;
      if (!motion.stalled) { waiting=true; continue; }
      const option=escapeRoute(candidate,group,box);
      if (option && option.room>best) {
        chosen=candidate;
        route=option;
        best=option.room;
      }
    }
    // Do not nudge the outer tasks while the median is still moving.
    if (!chosen) return waiting;
    beginEscape(chosen,route);
    return true;
  }

  function beginEscape(chosen,route) {
    const m=chosen.motion;
    m.confinedMs=0;
    beginSoftContour(chosen);
    m.narrowest=Math.min(...chosen.shape);
    route.startX=chosen.x;
    route.startY=chosen.y;
    m.escape=route;
    m.recoil=m.route=chosen.glide=null;
    m.stalled=m.sliding=false;
    m.stillMs=0;
    m.slipX=m.slipY=0;
  }

  function escapeRoute(b,group,box) {
    const {rx,ry,unit}=box;
    const near=[];
    let axis, opposition=-.35;
    for (const o of group) {
      if (o===b || !o.r) continue;
      const dx=(o.x-b.x)/rx, dy=(o.y-b.y)/ry, d=Math.hypot(dx,dy);
      if (!d || d>b.r+o.r+Math.max(3*unit,.08*b.r)) continue;
      if (o.motion.escape) return false;
      const x=dx/d,y=dy/d;
      for (const [u,v] of near) {
        const dot=x*u+y*v;
        if (dot<opposition) {
          opposition=dot;
          axis=[y-v,u-x];
        }
      }
      near.push([x,y]);
    }
    const length=axis ? Math.hypot(...axis) : 1;
    const [gx,gy]=openSpaceBias(b,group,box);
    const distance=Math.min(1.6*b.r,140*unit);
    let best=-Infinity, route;
    for (const [x,y] of dirs) {
      const along=axis ? Math.abs(x*axis[0]+y*axis[1])/length : 1;
      if (along<.86) continue;
      const px=b.x+x*distance*rx, py=b.y+y*distance*ry;
      const gap=clearance(b,group,box,px,py);
      const midway=clearance(b,group,box,(px+b.x)/2,(py+b.y)/2);
      if (gap<-.32*b.r || midway<-.45*b.r) continue;
      const score=gap+.6*midway+b.r*(along+.55*(gx*x+gy*y));
      if (score>best) {
        best=score;
        route={x,y,distance,room:(gap+.6*midway)/b.r,age:0,duration:clamp(distance/(.82*unit),96,180)};
      }
    }
    return route;
  }

  function advanceEscape(b,box,dt) {
    const m=b.motion, e=m.escape;
    const t=e.age/e.duration;
    e.age=Math.min(e.duration,e.age+dt);
    const u=e.age/e.duration;
    // Ease both ends, leaving the contact solver in charge of final positions.
    const step=e.distance*(u*u*(3-2*u)-t*t*(3-2*t))+
      Math.max(0,u-.65)*1.6*box.unit*dt;
    b.x+=step*e.x*box.rx;
    b.y+=step*e.y*box.ry;
    // Hold the narrow contour through the crossing. Increase compliance
    // gradually if the original travel time was insufficient.
    const squeeze=Math.sin(Math.PI*.5*Math.min(1,u*2.5));
    e.extra=Math.min(1,(e.extra || 0)+(u===1 ? dt/80 : 0));
    const width=1-((e.squeeze ?? .32)+.16*e.extra)*squeeze;
    const length=1+(.10-.25*e.extra)*squeeze;
    if (e.partner && e.extra>0) {
      // If centers align, establish distinct lanes before pushing farther.
      const lane=e.side ??= (Math.sign(b.x-e.partner.x) || e.y);
      b.x+=lane*.42*e.extra*box.unit*box.rx*dt;
    }
    const follow=1-Math.exp(-.22*dt);
    for (let k=0;k<N;k++) {
      const [x,y]=dirs[k];
      const radius=1/Math.hypot((x*e.x+y*e.y)/length,(x*e.y-y*e.x)/width);
      b.shape[k]=m.base[k]=lerp(b.shape[k],radius,follow);
    }
    m.narrowest=Math.min(...b.shape);
  }

  // Check actual progress after walls and neighbors have corrected positions.
  // The existing soft contour recovery restores the shape only after release.
  function resolveEscape(b,group,box) {
    const m=b.motion, e=m.escape;
    if (e.partner) {
      const other=e.partner;
      if (group.includes(other) && other.motion.escape?.partner===b) {
        const lead=(b.y-other.y)*e.y/box.ry;
        if (lead<.5*(b.r+other.r)) return;
        other.motion.x=-e.x;
        other.motion.y=-e.y;
        other.motion.escape=null;
      }
    } else {
      const dx=(b.x-e.startX)/box.rx, dy=(b.y-e.startY)/box.ry;
      if (dx*e.x+dy*e.y<e.distance-box.unit) {
        if (e.extra===1) {
          // Replan from the corrected center without resetting the contour
          // or losing the distance already covered.
          const [x,y]=openDirection(b,group,box,-.5*e.x,-.5*e.y,null,true);
          const remaining=Math.max(.5*b.r,e.distance-Math.hypot(dx,dy));
          Object.assign(e,{x,y,startX:b.x,startY:b.y,distance:remaining,
            duration:clamp(remaining/(.82*box.unit),60,180),age:0,extra:0});
        }
        return;
      }
    }
    m.x=e.x;
    m.y=e.y;
    m.escape=null;
  }

  // Small rebounds can reset the short stillness timer indefinitely.
  // Track a wider envelope independently, only for large crowded bubbles.
  function confined(b,box,dt) {
    const m=b.motion;
    const limit=.19*b.r;
    if (b.r<.22*(box.right-box.left)/box.rx || m.escape || m.pinned ||
        m.pressed || m.soft || b.fresh || !m.propulsion || m.flow || b.glide) {
      m.confinedMs=0;
      return false;
    }
    if (!m.confinedMs || Math.hypot((b.x-m.anchorX)/box.rx,(b.y-m.anchorY)/box.ry)>limit) {
      m.anchorX=b.x;
      m.anchorY=b.y;
      m.confinedMs=0;
    }
    m.confinedMs+=dt*16.7;
    if (m.confinedMs<Math.max(4000,2*limit/m.propulsion*16.7)) return false;
    m.confinedMs=0;
    return m.clock-m.touchAt<1200;
  }

  // In a narrow column the middle bubble cannot slide past a neighbor
  // alone. Let both yield sideways while the solver keeps them apart.
  function passNeighbor(b,group,box) {
    if (box.bottle || group.length>4 || group.length<3) return;
    const tasks=group.filter(o=>!o.edit);
    if (tasks.length!==3 || tasks.some(o=>o.fresh || o.motion.escape ||
        o.motion.soft || o.motion.pinned || o.motion.flow || o.glide)) return;
    tasks.sort((a,b)=>a.y-b.y);
    if (tasks[1]!==b) return;
    const {rx,ry,unit}=box;
    const width=(box.right-box.left)/rx;
    for (const other of box.deckCorner ? [tasks[0],tasks[2]] : [tasks[2],tasks[0]]) {
      const dx=(other.x-b.x)/rx, dy=(other.y-b.y)/ry;
      const sum=b.r+other.r;
      if (Math.abs(dx)<.45*sum || Math.hypot(dx,dy)>1.15*sum ||
          width<1.55*sum || width>=2*sum) continue;
      const distance=Math.abs(dy)*.88;
      const duration=clamp(distance/(.82*unit),110,210);
      const squeeze=1-width/(2*sum)+.08;
      for (const o of [b,other]) {
        beginEscape(o,{x:0,y:Math.sign(dy)*(o===b ? 1 : -1),
          partner:o===b ? other : b,distance,duration,squeeze,age:0});
      }
      return;
    }
  }

  // Measure continuous stillness around one anchor. Returning to the same
  // point after a loop must not count as time spent stuck.
  function trackStillness(b,box,dt,smallest) {
    const m=b.motion;
    m.stalled=false;
    if (m.escape || m.pinned || m.pressed || b.fresh || !m.propulsion ||
        !(m.clock-m.touchAt<unstick.recentContactMs)) {
      m.stillMs=0;
      return;
    }
    const limit=unstick.tolerancePx*m.unit;
    if (!m.stillMs || Math.hypot((b.x-m.originX)/box.rx,(b.y-m.originY)/box.ry)>limit) {
      m.originX=b.x;
      m.originY=b.y;
      m.stillMs=0;
    }
    m.stillMs+=dt*16.7;
    const priority=clamp(1-smallest/b.r,0,.5);
    m.stalled=m.stillMs>=unstick.waitMs-1000*priority;
  }

  function checkProgress(b,group,box) {
    const m=b.motion;
    if (!m.stalled) return;
    if (!startEscape(b,group,box)) {
      const bias=m.route ? -.9 : .08;
      m.route=openDirection(b,group,box,bias*m.x,bias*m.y,m,true);
      m.routeTime=unstick.routeSteps;
      m.sliding=true;
    }
    m.stillMs=0;
    m.stalled=false;
  }

  function releasePressure(b,group,box,dt) {
    const m=b.motion, {rx,ry,unit}=box;
    const strain=b.r*Math.max(0,1-m.narrowest);
    const pressure=m.blocked;
    m.blocked=0;
    if (b.edit || m.pinned || pressure<=.04*unit || strain<=.02*unit) return;
    const [ux,uy]=openDirection(b,group,box,
      .18*m.slideX-.04*m.blockY,.18*m.slideY+.04*m.blockX);
    m.slideX=ux; m.slideY=uy;
    const step=Math.min(strain*DRAG_DEFORMATION_CONFIG.releaseMobility,
      1.6*unit,pressure*6)*dt;
    // Position correction only: velocity has already been sampled.
    b.x+=ux*step*rx;
    b.y+=uy*step*ry;
  }

  // If position correction could not make room, withhold only this frame's
  // growth facing the obstruction. Never shrink past the previous contour.
  function deferGrowth(b,x,y,depth) {
    const m=b.motion;
    if (!m.soft) return;
    if (depth>m.blocked) {
      m.blocked=depth;
      m.blockX=x; m.blockY=y;
    }
    let changed=false;
    for (let k=0;k<N;k++) {
      const dot=dirs[k][0]*x+dirs[k][1]*y;
      if (dot<=0 || b.shape[k]<=m.profile[k]) continue;
      b.shape[k]=m.base[k]=Math.max(m.profile[k],b.shape[k]-depth*Math.min(1,2*dot)/b.r);
      changed=true;
    }
    if (changed) outline(b);
  }

  // When walls leave too little room to separate centers, constrain only
  // the facing arcs. The existing springs restore them as space opens.
  function constrainFilm(b,x,y,depth,dt) {
    const m=b.motion;
    const amount=Math.min(.035*dt,depth/b.r);
    for (let k=0;k<N;k++) {
      const dot=dirs[k][0]*x+dirs[k][1]*y;
      if (dot<=0) continue;
      const delta=Math.min(amount*dot*dot,b.shape[k]-(b.edit ? editCore : 1-dentLimit));
      if (delta<=0) continue;
      b.shape[k]-=delta;
      m.base[k]=Math.max(1-dentLimit,m.base[k]-delta);
      if (m.spring[k]>0) m.spring[k]=0;
    }
    m.active=true;
    outline(b);
  }

  function settleContours(group,box,dt) {
    const {rx,ry}=box;
    for (let i=0;i<group.length;i++) {
      const a=group[i];
      for (let j=i+1;j<group.length;j++) {
        const b=group[j];
        const soft=a.motion.soft || b.motion.soft;
        if (!soft && box.dragging) continue;
        const dx=(b.x-a.x)/rx,dy=(b.y-a.y)/ry;
        const reach=a.r*a.motion.radius+b.r*b.motion.radius;
        if (dx*dx+dy*dy>=reach*reach) continue;
        const d=Math.hypot(dx,dy),x=d?dx/d:1,y=d?dy/d:0;
        let depth=span(a,b,x,y,d)-d;
        if (depth<=.02*box.unit) continue;
        if (soft) {
          const share=a.motion.soft && b.motion.soft ? depth*.5 : depth;
          deferGrowth(a,x,y,share);
          deferGrowth(b,-x,-y,share);
          if (depth<=box.tolerance) continue;
          depth=span(a,b,x,y,d)-d;
          if (depth<=box.tolerance) continue;
        }
        const compression=depth/(a.r+b.r);
        constrainFilm(a,x,y,a.r*compression,dt);
        constrainFilm(b,-x,-y,b.r*compression,dt);
      }
    }
  }

  function solve(group,box,dt,mini) {
    const {rx,ry,fixed}=box;
    let recovering=false, needsCheck=false;
    for (const b of group) {
      const m=b.motion;
      m.unit=box.unit ?? 1;
      m.pressed=!mini && !!box.dragging;
      if (!m.pressed) m.dragSource=null;
      // Hand control to the pointer without discarding an unfinished pass.
      if (mini || m.pressed || fixed || !m.propulsion) {
        if (m.escape) {
          m.pausedEscape=m.escape;
          m.escape=null;
        }
      } else if (m.pausedEscape) {
        const route=m.pausedEscape;
        m.pausedEscape=null;
        if (!route.partner || group.includes(route.partner)) {
          beginSoftContour(b);
          m.escape=route;
          m.recoil=b.glide=null;
        }
      }

      if (m.pressed || b===fixed || !m.propulsion) m.route=null;
      if (!m.route) m.sliding=false;
      m.contactDepth=0;
      // Ease the transition between center correction and film compression.
      if (!mini) m.yielding=lerp(m.yielding || 0,m.route ? 1 : 0,1-Math.exp(-.15*dt));
      if (m.pressed && m.active) beginSoftContour(b);
      m.clock+=dt*16.7;
      m.pinned=b===fixed;
      if (m.pinned || m.pressed) {
        m.recoil=null;
        m.resistance*=Math.exp(-.32*dt);
      } else {
        m.resistance=0;
        coast(b,dt,rx,ry);
      }
      const unit=m.unit;
      // Resistance slows pointer input only. Corrections still need space
      // to move the bubble out of an obstructed corner.
      m.travel=mini || b.fresh ? 0 : travelLimit(b,unit,dt,box.dragging && m.pinned);
      m.mini=mini;
      m.vx=(b.x-(m.lastX ?? b.x))/(rx*dt);
      m.vy=(b.y-(m.lastY ?? b.y))/(ry*dt);
      // Apply a bounded tangential displacement after velocity sampling.
      // Blend changes of contact normal instead of flipping on every contact.
      if (m.sliding || m.slipX || m.slipY) {
        const active=m.sliding && !m.soft && m.clock-m.touchAt<contactGapMs;
        const tx=-m.normalY, ty=m.normalX;
        const speed=active ? (tx*m.route[0]+ty*m.route[1])*unstick.slide : 0;
        const blend=m.pinned || m.pressed || !m.propulsion ? 1 : 1-Math.exp(-.09*dt);
        m.slipX=lerp(m.slipX || 0,tx*speed,blend);
        m.slipY=lerp(m.slipY || 0,ty*speed,blend);
        if (Math.abs(m.slipX)+Math.abs(m.slipY)<.001) m.slipX=m.slipY=0;
        b.x+=m.slipX*m.propulsion*rx*dt;
        b.y+=m.slipY*m.propulsion*ry*dt;
      }
    }
    if (!mini && box.dragging) collectPressure(group,box,dt);
    for (const b of group) {
      const m=b.motion;
      if (m.escape) advanceEscape(b,box,dt);
      else if (!mini && m.soft) {
        dragContour(b,dt,group,box);
        if (!m.pressed && m.soft) {
          recovering=true;
          if (m.blocked) releasePressure(b,group,box,dt);
        }
      }
      else if (!mini && m.active) deform(b,dt);
      if (mini || !m.active) {
        m.outline=circle;
        m.n=circle.length;
        m.left=m.right=m.top=m.bottom=m.radius=1;
      } else {
        outline(b);
      }
      // Only constrains growth if a changing viewport cannot fit the outline.
      b.r=Math.min(b.r,(box.right-box.left)/(rx*(m.left+m.right)),
        (box.bottom-box.top)/(ry*(m.top+m.bottom)));
      contain(b,box);
    }
    for (let pass=0;pass<maxPasses;pass++) {
      let error=0;
      for (let i=0;i<group.length;i++) {
        const a=group[i];
        for (let j=i+1;j<group.length;j++) {
          const b=group[j];
          const dx=(b.x-a.x)/rx, dy=(b.y-a.y)/ry;
          const reach=a.r*a.motion.radius+b.r*b.motion.radius;
          const d2=dx*dx+dy*dy;
          if (d2>=reach*reach) continue;
          const d=Math.sqrt(d2), x=d?dx/d:1, y=d?dy/d:0;
          const overlap=span(a,b,x,y,d)-d;
          if (overlap<=0) continue;
          if (!pass) {
            contact(a,b,x,y,d,overlap);
            if ((a===fixed || b===fixed) && !fixed.motion.pressed) {
              fixed.motion.resistance=Math.max(fixed.motion.resistance,overlap/fixed.motion.unit);
            }
          }
          error=Math.max(error,overlap);
          const finish=!mini && !recovering && !box.dragging && overlap<=box.tolerance;
          const yieldRatio=mini || recovering || box.dragging ? 0 : Math.max(a.motion.yielding,b.motion.yielding);
          const gain=lerp(finish ? 1 : correction,.06,yieldRatio);
          separate(a,b,x,y,overlap*gain,box);
        }
      }
      needsCheck=error>0;
      if (!error) break;
      for (const b of group) {
        b.motion.correcting=!mini;
        error=Math.max(error,contain(b,box));
        b.motion.correcting=false;
      }
      if (error<=box.tolerance) break;
    }
    if (!mini && (recovering || (!box.dragging && needsCheck))) settleContours(group,box,dt);
    for (const b of group) if (b.motion.escape) resolveEscape(b,group,box);
    let smallest=Infinity;
    if (!mini && !box.dragging) {
      for (const b of group) {
        if (!b.edit && !b.fresh && b.r>0) smallest=Math.min(smallest,b.r);
      }
    }
    for (const b of group) {
      // Check all candidates on the same frame before selecting the median.
      if (!mini && !fixed && !b.edit) {
        trackStillness(b,box,dt,smallest);
        if (confined(b,box,dt)) passNeighbor(b,group,box);
      } else { b.motion.stillMs=b.motion.confinedMs=0; b.motion.stalled=false; }
    }
    for (const b of group) {
      if (!mini && !b.edit) checkProgress(b,group,box);
      b.motion.lastX=b.x;
      b.motion.lastY=b.y;
    }
  }
  return {compliance:compliance.slice(),dirs,start,drift,solve,reflect,ripple,dragStep,drag};
})();
