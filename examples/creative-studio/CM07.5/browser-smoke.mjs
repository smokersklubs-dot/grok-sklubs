import {chromium} from "playwright";
import assert from "node:assert/strict";
const browser=await chromium.launch({headless:true,args:["--enable-unsafe-webgpu","--use-angle=swiftshader","--enable-features=Vulkan"]});
try{
 const page=await browser.newPage();
 await page.goto("http://127.0.0.1:4173/preview.html");
 await page.waitForFunction(()=>typeof window.cm07Run==="function");
 for(const scene of ["cloth","soft-body"]){
  const report=await page.evaluate(s=>window.cm07Run(s),scene);
  assert.ok(report.vertices>0&&report.maxMovement>0);
  assert.equal(report.productionQualified,false);
  console.log(JSON.stringify({scene,...report,hardwareQualified:false}));
 }
}finally{await browser.close();}
