// Screenshots for the PR: node shots.mjs <folder>
import {serve,chromium,open,longTrip} from "./harness.mjs";
const dir=process.argv[2],s=await serve(),b=await chromium.launch();
await Promise.all([["web",{deviceScaleFactor:2}],["phone",{viewport:{width:390,height:844},deviceScaleFactor:2}]].map(async([k,o])=>{
  const {p}=await open(b,s.url,undefined,o);const go=p.evaluate(()=>printPoFromList("o1"));await p.waitForSelector("#tripPrintDlg[open]");await p.waitForTimeout(400);
  await p.screenshot({path:`${dir}/1-choice-${k}.png`});await p.click("#tripPrintDlg [data-p=all]");await go;
  if(k==="web")await p.pdf({path:`${dir}/sample-whole-trip.pdf`,preferCSSPageSize:true,printBackground:true})}));
const {p}=await open(b,s.url,longTrip());const go=p.evaluate(()=>printPoFromList("or1"));await p.click("#tripPrintDlg [data-p=all]");await go;
await p.pdf({path:`${dir}/sample-rajnigandha-trip.pdf`,preferCSSPageSize:true,printBackground:true});
await b.close();s.close();
