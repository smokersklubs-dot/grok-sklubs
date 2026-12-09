// Explicit operator-supplied official Godot 4.4.1 templates. No installs, no signing secrets in output.
import {mkdtemp,writeFile,mkdir,readFile,stat,rm} from 'node:fs/promises';import {join,resolve,isAbsolute} from 'node:path';import {tmpdir} from 'node:os';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';import {buildGodot3D} from './godot3d.mjs';import {demoRows} from './rules.mjs';
const binary=process.env.GODOT_BIN,platform=process.argv[2],template=platform==='windows'?process.env.GODOT_WINDOWS_TEMPLATE:process.env.GODOT_ANDROID_TEMPLATE;
if(!['windows','android'].includes(platform)||!binary||!template||!isAbsolute(binary)||!isAbsolute(template))throw Error('Explicit matching Godot binary and export template required');
const run=promisify(execFile),opt={timeout:180000,maxBuffer:4*1024*1024};
assert.match((await run(binary,['--version'],opt)).stdout,/^4\.4\.1\.stable/);
const dir=await mkdtemp(join(tmpdir(),'cm064-platform-')),out=resolve(process.argv[3]??('release-'+platform));
const digest=async f=>createHash('sha256').update(await readFile(f)).digest('hex');
try{
 await mkdir(out,{recursive:false});for(const f of buildGodot3D(demoRows).files)await writeFile(join(dir,f.path),platform==='android'&&f.path==='project.godot'?f.content+'\ntextures/vram_compression/import_etc2_astc=true\n':f.content,{flag:'wx'});
 const windows=platform==='windows',name=windows?'Windows Desktop':'Android',basename=windows?'CrystalVault.exe':'CrystalVault-debug.apk';
 const base='[preset.0]\nname='+JSON.stringify(name)+'\nplatform='+JSON.stringify(name)+'\nrunnable=true\nexport_filter="all_resources"\ninclude_filter="*.json"\nexclude_filter=""\nexport_path=""\n[preset.0.options]\n';
 const options=windows?'custom_template/release='+JSON.stringify(template)+'\nbinary_format/embed_pck=false\nbinary_format/architecture="x86_64"\napplication/modify_resources=false\ncodesign/enable=false\napplication/export_angle=0\napplication/export_d3d12=0\n':'custom_template/debug='+JSON.stringify(template)+'\ngradle_build/use_gradle_build=false\ngradle_build/target_sdk="35"\narchitectures/armeabi-v7a=false\narchitectures/arm64-v8a=true\narchitectures/x86=false\narchitectures/x86_64=true\npackage/unique_name="fr.sklubot.crystalvault"\npackage/name="Crystal Vault"\npackage/signed=true\npermissions/internet=false\n';
 await writeFile(join(dir,'export_presets.cfg'),base+options);
 const check=log=>assert.doesNotMatch(log.stdout+log.stderr,/SCRIPT ERROR|Parse Error|ERROR:/i);
 check(await run(binary,['--headless','--path',dir,'--editor','--import'],opt));
 const file=join(out,basename);check(await run(binary,['--headless','--verbose','--path',dir,windows?'--export-release':'--export-debug',name,file],opt));
 const bytes=await readFile(file);assert.ok(bytes.length>100000);
 const files=[basename];
 if(windows){assert.equal(bytes.toString('ascii',0,2),'MZ');const pe=bytes.readUInt32LE(60);assert.equal(bytes.readUInt32LE(pe),0x4550);assert.equal(bytes.readUInt16LE(pe+4),0x8664);const pack=await readFile(join(out,'CrystalVault.pck'));assert.equal(pack.toString('ascii',0,4),'GDPC');files.push('CrystalVault.pck');}
 else{assert.equal(bytes.readUInt32LE(0),0x04034b50);const tools=process.env.CM064_ANDROID_BUILD_TOOLS;if(!tools||!isAbsolute(tools))throw Error('Reviewed Android build-tools path required');const badging=await run(join(tools,'aapt2'),['dump','badging',file],opt);assert.match(badging.stdout,/package: name='fr\.sklubot\.crystalvault'/);assert.match(badging.stdout,/launchable-activity:/);assert.match(badging.stdout,/arm64-v8a/);assert.match(badging.stdout,/x86_64/);const verified=await run(join(tools,'apksigner'),['verify','--verbose',file],opt);assert.match(verified.stdout,/Verified using v2 scheme.*true/);await writeFile(join(out,'apk-inspection.txt'),badging.stdout+'\n'+verified.stdout);files.push('apk-inspection.txt');}
 const manifest={platform:windows?'windows-x64':'android-debug',files:await Promise.all(files.map(async name=>({name,bytes:(await stat(join(out,name))).size,sha256:await digest(join(out,name))}))),runtimeVerified:false,visualVerified:false,productionSigned:false};
 await writeFile(join(out,'manifest.json'),JSON.stringify(manifest,null,2));console.log(JSON.stringify(manifest));
}finally{await rm(dir,{recursive:true,force:true});}
