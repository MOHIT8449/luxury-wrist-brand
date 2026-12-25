// Text size A- / A / A+ (erp-shell.js): the Transport panel of a PO fits the screen, so Submit is never cut off.
import test from "node:test";import assert from "node:assert/strict";
import {serve,chromium,open} from "../trip-print/harness.mjs";
const skip=chromium?false:"playwright is not installed";
const box=p=>p.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),c=r("#reviewModal .modal-card"),b=r("#approveOrderBtn");
  return {top:c.top,bottom:c.bottom,left:c.left,right:c.right,btnTop:b.top,btnBottom:b.bottom,btnH:b.height,h:innerHeight,w:innerWidth,size:Number(getComputedStyle(document.querySelector(".erp-main")).zoom)}});
for(const [name,width,height] of [["small laptop",1350,638],["narrow window",1000,640],["phone",390,780]])
  test("Submit of the Transport panel is on the screen at every text size: "+name,{skip},async()=>{
    const s=await serve(),b=await chromium.launch();
    try{const {p,errs}=await open(b,s.url,undefined,{viewport:{width,height}});
      for(const [n,size] of [[2,1.1],[0,.92],[1,1]]){
        // The text size buttons sit in the closed menu on a phone: click them by script.
        await p.evaluate(n=>document.querySelector('[data-fs="'+n+'"]').click(),n);
        await p.evaluate(()=>openTransportAllocation("o5"));await p.waitForTimeout(500);
        const x=await box(p),at=name+" size "+size+" "+JSON.stringify(x);
        assert.equal(x.size,size,at);
        assert.ok(x.btnH>20&&x.btnTop>0&&x.btnBottom<=x.h+1,"Submit on screen: "+at);
        assert.ok(Math.abs(x.top)<=1&&Math.abs(x.bottom-x.h)<=2,"panel is as tall as the screen: "+at);
        assert.ok(x.left>=-1&&x.right<=x.w+1,"panel inside the width: "+at);
        await p.evaluate(()=>closeModal());
      }
      // A+ kept from last time: right on a fresh open too.
      await p.evaluate(()=>localStorage.setItem("lwbFs","2"));await p.reload();
      await p.waitForFunction(()=>typeof orders!=="undefined"&&orders.length>5);await p.waitForTimeout(500);
      await p.evaluate(()=>openTransportAllocation("o5"));await p.waitForTimeout(500);
      const x=await box(p);assert.equal(x.size,1.1);assert.ok(x.btnBottom<=x.h+1&&x.btnH>20,"after reload: "+JSON.stringify(x));
      assert.deepEqual(errs,[]);
    }finally{await b.close();s.close()}
  });
