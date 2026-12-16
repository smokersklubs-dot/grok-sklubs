import {useId,useState} from "react";
import {scoreQuiz,summarizePoll,type QuizBlock,type PollBlock} from "./quiz-poll";
export function QuizView({quiz}:{quiz:QuizBlock}){return <QuizSession key={JSON.stringify(quiz)} quiz={quiz}/>;}
function QuizSession({quiz}:{quiz:QuizBlock}){
 const prefix=useId(),[answers,setAnswers]=useState<Record<string,number>>(()=>Object.create(null)),[done,setDone]=useState(false);
 const score=scoreQuiz(quiz,answers);
 return <section><h3>{quiz.title}</h3><p>{score.results.filter(r=>r.answered).length} / {quiz.questions.length}</p>
 {quiz.questions.map(q=><fieldset key={q.id}><legend>{q.prompt} ({q.points} pts)</legend>{q.options.map((o,i)=><label key={i} style={{display:"block"}}><input type="radio" name={prefix+"-"+q.id} checked={Object.hasOwn(answers,q.id)&&answers[q.id]===i} disabled={done} onChange={()=>setAnswers(old=>Object.assign(Object.create(null),old,{[q.id]:i}))}/>{o}</label>)}
 {done&&<p>{score.results.find(r=>r.id===q.id)?.correct?"Correct":"Incorrect"} — {q.options[q.correct]}. {q.explanation}</p>}</fieldset>)}
 <button type="button" disabled={!score.complete||done} onClick={()=>setDone(true)}>Check answers</button><button type="button" onClick={()=>{setAnswers(Object.create(null));setDone(false);}}>Reset</button>{done&&<p role="status">Score: {score.earned} / {score.max}</p>}</section>;
}
export function PollView({poll}:{poll:PollBlock}){return <PollSession key={JSON.stringify(poll)} poll={poll}/>;}
function PollSession({poll}:{poll:PollBlock}){
 const prefix=useId(),[choice,setChoice]=useState<number|null>(null),[vote,setVote]=useState<number|null>(null);
 const result=summarizePoll(poll,vote===null?[]:[vote]);
 return <section><h3>{poll.title}</h3><fieldset><legend>{poll.question}</legend>{poll.options.map((o,i)=><label key={i} style={{display:"block"}}><input type="radio" name={prefix} checked={choice===i} disabled={vote!==null} onChange={()=>setChoice(i)}/>{o}</label>)}</fieldset>
 <button type="button" disabled={choice===null||vote!==null} onClick={()=>setVote(choice)}>Record local answer</button><button type="button" onClick={()=>{setChoice(null);setVote(null);}}>Reset</button>
 {vote!==null&&<div aria-live="polite"><p>Local result only — {result.total} response. No shared voting service.</p>{result.points.map(p=><div key={p.label}><span>{p.label}: {p.value}</span><progress aria-label={p.label} value={p.value} max={Math.max(1,result.total)}/></div>)}</div>}</section>;
}
