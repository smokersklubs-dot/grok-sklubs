import { buildPdf, pdfPageGeometry, PRINT_FORMATS } from "../src/lib/creative-graphics/pdf.ts";
import assert from "node:assert/strict"; import {test} from "node:test";
const first=Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAIABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAACP/EABgRAAIDAAAAAAAAAAAAAAAAAAAJRoTE/9oADAMBAAIRAxEAPwCL0hgVCy5XR2DUYZGbuQ//2Q==","base64"), second=Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAQAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAYEAACAwAAAAAAAAAAAAAAAAAACEWEw//EABUBAQEAAAAAAAAAAAAAAAAAAAcJ/8QAGhEAAAcAAAAAAAAAAAAAAAAAAAQFCDiEtP/aAAwDAQACEQMRAD8Ami1UDaxAaqBtYgqkyWMSBa2mQgO+kSt1shcf/9k=","base64");
test("96dpi keeps legacy page size and 300dpi uses physical inches without resampling",()=>{
 assert.deepEqual(pdfPageGeometry(960,480,{dpi:96,bleedMm:0}),{widthPt:720,heightPt:360,widthMm:254,heightMm:127,trimWidthMm:254,trimHeightMm:127,bleedPt:0});
 const g=pdfPageGeometry(3000,1500,{dpi:300,bleedMm:0});assert.equal(g.widthPt,720);assert.equal(g.heightPt,360);assert.equal(g.widthMm,254);
});
test("A4 3mm bleed print preset reports physical trim size, within pixel rounding",()=>{
 const a=PRINT_FORMATS.find(p=>p.name.startsWith("A4")&&p.bleedMm===3);const g=pdfPageGeometry(a.width,a.height,a);
 assert.ok(Math.abs(g.trimWidthMm-210)<0.05);assert.ok(Math.abs(g.trimHeightMm-297)<0.05);
 assert.ok(g.bleedPt>8.5&&g.bleedPt<8.51);
});
test("PDF uses exact source JPEG, dimensions, multiple page sizes and selected DPI",()=>{
 const pdf=Buffer.from(buildPdf([{jpeg:first,width:16,height:8},{jpeg:second,width:8,height:16}],{dpi:300,bleedMm:0}));
 const x=pdf.toString("latin1");assert.match(x,/\/MediaBox \[0 0 3\.84 1\.92\]/);assert.match(x,/\/MediaBox \[0 0 1\.92 3\.84\]/);
 assert.match(x,/\/Width 16 \/Height 8 \/ColorSpace \/DeviceRGB/);assert.ok(pdf.indexOf(first)>=0&&pdf.indexOf(second)>=0);
 assert.ok(!x.includes("/TrimBox"),"no invented bleed or trim in the default zero-bleed case");
});
test("invalid print dimension, unsupported dpi, impossible bleed and mismatched JPEG fail",()=>{
 for(const a of [{dpi:0,bleedMm:0},{dpi:300,bleedMm:3},{dpi:300,bleedMm:-1}])assert.throws(()=>pdfPageGeometry(16,8,a));
 assert.throws(()=>buildPdf([{jpeg:first,width:8,height:16}],{dpi:300,bleedMm:0}),/dimensions/i);
 assert.throws(()=>buildPdf([{jpeg:Buffer.from("bad"),width:16,height:8}]));
});
