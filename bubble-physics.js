'use strict';

// Simulation coordinates are pixels on the main canvas and isotropic bottle
// units in the expanded view. Only positions need the rx/ry conversion.
const bubblePhysics = (() => {
  const N = 48, TAU = 2*Math.PI;
  const dirs = Array.from({length:N}, (_,k) => [Math.cos(TAU*k/N), Math.sin(TAU*k/N)]);
  const limits = [.60, .50, .40];
  const compliance = [.85, 1, 1.15];
  const lerp = (a,b,t) => a+(b-a)*t;
  const sample = (values,s) => s < .5 ? lerp(values[0],values[1],2*s) : lerp(values[1],values[2],2*s-1);
  const clamp = (x,low,high) => Math.max(low,Math.min(high,x));

  function start(b) {
    const angle = Math.random()*TAU;
    b.motion = {
      x:Math.cos(angle), y:Math.sin(angle), turn:0, next:0, target:0,
      pressure:new Float32Array(N), spring:new Float32Array(N),
      profile:new Float32Array(N), free:new Float32Array(N),
      outline:new Float64Array(4*N), radius:1,
    };
    b.rest = b.shape.slice();
    return b.motion;
  }

  function drift(b,dt,speed,unit,rx,ry) {
    const m=b.motion;
    // The setting controls propulsion only. Direction changes have their own
    // clock, and drag momentum is integrated separately by the caller.
    m.speed ??= speed;
    m.speed = lerp(m.speed,speed,1-Math.exp(-.115*dt));
    if (Math.abs(m.speed-speed)<.001) m.speed=speed;
    if (!m.speed) return;
    m.next-=dt;
    if (m.next<=0) {
      m.target=(Math.random()-.5)*.018;
      m.next=45+Math.random()*135;
    }
    m.turn=lerp(m.turn,m.target,1-Math.exp(-.035*dt));
    const angle=m.turn*dt, cos=Math.cos(angle), sin=Math.sin(angle);
    const x=m.x*cos-m.y*sin, y=m.y*cos+m.x*sin;
    const length=Math.sqrt(x*x+y*y);
    m.x=x/length;
    m.y=y/length;
    const step=unit*(.23-.09*m.size)*m.speed*dt;
    b.x+=m.x*step*rx;
    b.y+=m.y*step*ry;
  }

  // A broad, smooth lobe per contact. Sum before saturating so simultaneous
  // contacts do not depend on pair order.
  function press(b,x,y,force) {
    if (b.edit || force<=0) return;
    const m=b.motion;
    for (let k=0;k<N;k++) {
      const dot=dirs[k][0]*x+dirs[k][1]*y;
      if (dot>0) m.pressure[k]+=force*dot*dot*dot*(.35+.65*dot);
    }
  }

  function loadContacts(group,rx,ry) {
    for (let i=0;i<group.length;i++) {
      const a=group[i];
      for (let j=i+1;j<group.length;j++) {
        const b=group[j], sum=a.r+b.r;
        const dx=(b.x-a.x)/rx, dy=(b.y-a.y)/ry;
        const d2=dx*dx+dy*dy;
        if (d2>sum*sum*1.25 || sum<.001) continue;
        const d=Math.sqrt(d2), x=d?dx/d:1, y=d?dy/d:0;
        // Measure compression against the undented shapes, not the already
        // corrected contours. A small contact preload gives way under pressure.
        const angle=Math.atan2(y,x)*N/TAU+N;
        const index=Math.floor(angle), t=angle-index;
        const k=index%N, opposite=(k+N/2)%N;
        const ar=lerp(a.rest[k],a.rest[(k+1)%N],t);
        const br=lerp(b.rest[opposite],b.rest[(opposite+1)%N],t);
        const compression=a.r*ar+b.r*br-d;
        const scale=Math.max(.001,Math.min(a.r,b.r));
        if (compression<-.025*scale) continue;
        const force=.048*clamp(1+compression/(.025*scale),0,1)
          + .82*Math.max(0,compression)/sum;
        press(a,x,y,force*(.8+.4*b.r/sum));
        press(b,-x,-y,force*(.8+.4*a.r/sum));
      }
    }
  }

  function deform(b,dt) {
    const m=b.motion, cap=sample(limits,m.size), ease=sample(compliance,m.size);
    let missing=0, room=0, cross=0;
    for (let k=0;k<N;k++) {
      const rest=b.rest[k], load=m.pressure[k]*ease;
      const dent=load ? cap*Math.tanh(load/cap) : 0;
      const r=m.profile[k]=Math.max(1-cap,rest-dent);
      const free=m.free[k]=1/(1+load*16)**2;
      missing+=rest*rest-r*r;
      cross+=r*free;
      room+=free*free;
    }
    // Approximate polar area with sum(r^2). Solve for a single outward
    // displacement weighted toward sectors free of contact.
    const bulge=Math.min(.24,missing/(cross+Math.sqrt(cross*cross+room*missing)+1e-8));
    const damping=Math.exp(-.245*dt);
    for (let k=0;k<N;k++) {
      const target=m.profile[k]+bulge*m.free[k];
      m.spring[k]=m.spring[k]*damping+(target-b.shape[k])*.035*dt;
      b.shape[k]=clamp(b.shape[k]+m.spring[k]*dt,1-cap,1.32);
    }
  }

  // Bound each quadratic arc by its tangents on convex sections and its
  // endpoint chord in dents. This preserves concavities in collision tests.
  function outline(b) {
    const m=b.motion, p=m.outline;
    let n=0, radius=0, left=0, right=0, top=0, bottom=0;
    for (let k=0;k<N;k++) {
      const prev=(k+N-1)%N, next=(k+1)%N;
      const r=b.shape[k], x=dirs[k][0]*r, y=dirs[k][1]*r;
      const ax=dirs[prev][0]*b.shape[prev], ay=dirs[prev][1]*b.shape[prev];
      const bx=dirs[next][0]*b.shape[next], by=dirs[next][1]*b.shape[next];
      if ((x-ax)*(by-y)<(y-ay)*(bx-x)) {
        p[n++]=(ax+x)/2; p[n++]=(ay+y)/2;
        p[n++]=(bx+x)/2; p[n++]=(by+y)/2;
      } else {
        p[n++]=x; p[n++]=y;
      }
      radius=Math.max(radius,r);
      left=Math.max(left,-x); right=Math.max(right,x);
      top=Math.max(top,-y); bottom=Math.max(bottom,y);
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
  function span(a,b,x,y,d) {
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

  function reflect(b,x,y) {
    const m=b.motion;
    const inward=m.x*x+m.y*y;
    if (inward>0) {
      m.x-=2*inward*x;
      m.y-=2*inward*y;
    }
    if (b.glide) {
      const g=b.glide.x*x+b.glide.y*y;
      if (g>0) {
        b.glide.x-=1.45*g*x;
        b.glide.y-=1.45*g*y;
      }
    }
  }

  // Add a short, damped kick along the impact normal. Use actual approach
  // speed so tangential motion and resting pressure cannot drive a bounce.
  function rebound(a,b,x,y,fixed) {
    if (a.edit || b.edit || a.fresh || b.fresh) return;
    const ma=a.motion, mb=b.motion;
    const closing=(ma.vx-mb.vx)*x+(ma.vy-mb.vy)*y;
    if (closing<=0) return;
    const impulse=Math.min(.012*Math.min(a.r,b.r),closing*1.15);
    const share=b.r/(a.r+b.r);
    kick(a,-impulse*share);
    kick(b,impulse*(1-share));

    function kick(body,amount) {
      if (body===fixed || body.motion.cooldown>0) return;
      const glide=body.glide ??= {x:0,y:0};
      glide.x+=amount*x;
      glide.y+=amount*y;
      body.motion.cooldown=10;
    }
  }

  function contain(b,box) {
    if (b===box.fixed) return 0;
    const {rx,ry}=box, m=b.motion, x=b.x, y=b.y;
    const l=box.left+b.r*m.left*rx, r=box.right-b.r*m.right*rx;
    const t=box.top+b.r*m.top*ry, u=box.bottom-b.r*m.bottom*ry;
    if (x<l) reflect(b,-1,0);
    if (x>r) reflect(b,1,0);
    if (y<t) reflect(b,0,-1);
    if (y>u) reflect(b,0,1);
    b.x=clamp(x,l,r); b.y=clamp(y,t,u);
    if (box.corner) {
      box.corner(b);
      b.x=clamp(b.x,l,r); b.y=clamp(b.y,t,u);
    }
    return Math.max(Math.abs(x-b.x)/rx,Math.abs(y-b.y)/ry);
  }

  function solve(group,box,dt,mini) {
    const {rx,ry,fixed}=box;
    if (!mini) {
      for (const b of group) b.motion.pressure.fill(0);
      loadContacts(group,rx,ry);
    }
    for (const b of group) {
      const m=b.motion;
      m.vx=(b.x-(m.lastX ?? b.x))/(rx*dt);
      m.vy=(b.y-(m.lastY ?? b.y))/(ry*dt);
      m.cooldown=Math.max(0,(m.cooldown || 0)-dt);
      if (mini) {
        m.left=m.right=m.top=m.bottom=m.radius=1;
      } else {
        deform(b,dt);
        outline(b);
      }
      // Only constrains growth if a changing viewport cannot fit the outline.
      b.r=Math.min(b.r,(box.right-box.left)/(rx*(m.left+m.right)),
        (box.bottom-box.top)/(ry*(m.top+m.bottom)));
      contain(b,box);
    }
    const passes=mini?3:36;
    for (let pass=0;pass<passes;pass++) {
      let error=0;
      for (let i=0;i<group.length;i++) {
        const a=group[i];
        for (let j=i+1;j<group.length;j++) {
          const b=group[j];
          if (a===fixed && b.edit) continue;
          const dx=(b.x-a.x)/rx, dy=(b.y-a.y)/ry;
          const reach=a.r*a.motion.radius+b.r*b.motion.radius;
          const d2=dx*dx+dy*dy;
          if (d2>=reach*reach) continue;
          const d=Math.sqrt(d2), x=d?dx/d:1, y=d?dy/d:0;
          const required=mini?reach:span(a,b,x,y,d);
          const overlap=required-d;
          if (overlap<=0) continue;
          if (!pass) {
            if (a!==fixed) reflect(a,x,y);
            if (b!==fixed) reflect(b,-x,-y);
            if (!mini) rebound(a,b,x,y,fixed);
          }
          error=Math.max(error,overlap);
          // Follow the pointer exactly while there is space. Yield under
          // sustained pressure rather than crushing a neighbor against a wall.
          const lock=pass<4 ? fixed : null;
          const share=a===lock ? 0 : b===lock || b.edit ? 1 : b.r/(a.r+b.r || 1);
          a.x-=x*rx*overlap*share; a.y-=y*ry*overlap*share;
          b.x+=x*rx*overlap*(1-share); b.y+=y*ry*overlap*(1-share);
        }
      }
      if (!error) break;
      for (const b of group) error=Math.max(error,contain(b,box));
      if (error<box.tolerance) break;
      if (!mini && pass===passes-1) {
        // Limit growth only for trapped pairs, after all position constraints.
        for (let i=0;i<group.length;i++) {
          const a=group[i];
          for (let j=i+1;j<group.length;j++) {
            const b=group[j];
            const dx=(b.x-a.x)/rx, dy=(b.y-a.y)/ry, d=Math.hypot(dx,dy);
            if (!d || d>=a.r*a.motion.radius+b.r*b.motion.radius || (a===fixed && b.edit)) continue;
            const required=span(a,b,dx/d,dy/d,d);
            if (required<=d) continue;
            const ratio=d/required;
            a.r*=ratio;
            if (!b.edit) b.r*=ratio;
          }
        }
      }
    }
    for (const b of group) {
      b.motion.lastX=b.x;
      b.motion.lastY=b.y;
    }
  }
  return {dirs,start,drift,solve,reflect};
})();
