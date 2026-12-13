import {writeFile} from 'node:fs/promises';import {campaign,scenarios} from './playtest.mjs';
const count=Number(process.argv[2]??8),seed=Number(process.argv[3]??42);
const report=await campaign(scenarios(count,seed));await writeFile('playtest-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify({total:report.total,passed:report.passed,failed:report.failed,complete:report.complete}));if(!report.complete)process.exitCode=1;
