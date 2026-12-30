// Screenshots with sample data: node shots.mjs <folder>. Google opens without a key, so its picture carries Google's test watermark.
import {serve,open,chromium} from './harness.mjs';
const dir=process.argv[2],s=await serve(),b=await chromium.launch();
for(const [n,o] of [['web',{width:1366,height:850,scale:2}],['phone',{width:390,height:844,scale:2,mobile:true}]]){
  const {p,errors}=await open(b,s.base,{...o,google:'real'});await p.waitForTimeout(6000);
  const tip=p.getByRole('button',{name:'OK',exact:true});if(await tip.count())await tip.first().click().catch(()=>{});
  await p.evaluate(()=>document.activeElement?.blur());
  await p.screenshot({path:`${dir}/1-map-${n}.png`});
  await p.evaluate(()=>document.querySelector('[data-tab=record]').click());await p.waitForTimeout(500);await p.screenshot({path:`${dir}/2-record-today-${n}.png`});
  await p.evaluate(()=>document.querySelector('[data-k=d7]').click());await p.waitForTimeout(500);await p.screenshot({path:`${dir}/3-record-7days-${n}.png`});
  console.log(n,errors);await p.context().close();
}
await b.close();s.close();
