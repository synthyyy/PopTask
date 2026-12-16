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
      hit:new Float32Array(N), pressure:new Float32Array(N), spring:new Float32Array(N),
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
    const decay=Math.exp(-.08*dt);
    for (let k=0;k<N;k++) {
      const rest=b.rest[k], load=(m.pressure[k]+m.hit[k]/(1+2*m.pressure[k]))*ease;
      m.hit[k]*=decay;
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
      const next=b.shape[k]+clamp(m.spring[k],-.04,.04)*dt;
      b.shape[k]=clamp(next,1-cap,1.32);
      if (b.shape[k]!==next) m.spring[k]=0;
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

  // Keep a short-lived imprint of real contact, even after the solver has
  // separated the contours. Repeated constraint passes must not add force.
  function imprint(b,x,y,depth) {
    if (b.edit || !b.r || b.motion.mini) return;
    const load=.24+Math.min(.08,depth/b.r*.65);
    const hit=b.motion.hit;
    for (let k=0;k<N;k++) {
      const dot=dirs[k][0]*x+dirs[k][1]*y;
      if (dot>0) {
        const lobe=dot*dot*dot*dot;
        hit[k]=Math.max(hit[k],load*lobe*(.25+.75*lobe*dot*dot));
      }
    }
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

  function dragStep(b,unit,dt) {
    return Math.min(18*unit,b.r*.16+2*unit)*dt;
  }

  function curveContact(b,box) {
    const {rx,ry}=box, m=b.motion;
    const top=b.y-m.top*b.r*ry, bottom=b.y+m.bottom*b.r*ry;
    if (top>=34 && bottom<=88) return;
    const upper=top<34;
    const lower=bottom>88;
    // Project the deepest offending contour point onto the curved wall.
    // Include edge midpoints near the concave shoulder.
    for (let pass=0;pass<5;pass++) {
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
      imprint(b,nx,ny,depth);
      reflect(b,nx,ny);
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
    if (b.x<l) { reflect(b,-1,0); imprint(b,-1,0,(l-b.x)/rx); }
    if (b.x>r) { reflect(b,1,0); imprint(b,1,0,(b.x-r)/rx); }
    if (b.y<t) { reflect(b,0,-1); imprint(b,0,-1,(t-b.y)/ry); }
    if (b.y>u) { reflect(b,0,1); imprint(b,0,1,(b.y-u)/ry); }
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

  function solve(group,box,dt,mini) {
    const {rx,ry,fixed}=box;
    if (!mini) {
      for (const b of group) b.motion.pressure.fill(0);
      loadContacts(group,rx,ry);
    }
    for (const b of group) {
      const m=b.motion;
      const unit=box.unit ?? 1;
      m.travel=mini || b.fresh || b.edit ? 0 : b===fixed
        ? dragStep(b,unit,dt)
        : Math.min(9*unit,b.r*.08+2*unit)*dt;
      m.mini=mini;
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
          if (!mini && !b.edit && pass<2) {
            imprint(a,x,y,overlap);
            imprint(b,-x,-y,overlap);
          }
          if (!pass) {
            if (a!==fixed) reflect(a,x,y);
            if (b!==fixed) reflect(b,-x,-y);
            if (!mini) rebound(a,b,x,y,fixed);
          }
          error=Math.max(error,overlap);
          // Follow the pointer exactly while there is space. Yield under
          // sustained pressure rather than crushing a neighbor against a wall.
          const lock=pass===0 ? fixed : null;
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
  return {dirs,start,drift,solve,reflect,imprint,dragStep};
})();
