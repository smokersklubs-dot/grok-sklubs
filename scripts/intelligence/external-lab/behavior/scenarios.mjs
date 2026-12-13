// Original synthetic policy/state fixtures; no model, external tools or customer data.
export const cases = Object.freeze([
  {id:"correction",turns:[{quantity:120,unitPrice:3},{quantity:150}], expected:{quantity:150,unitPrice:3,total:450}},
  {id:"continue",turns:[{objective:"three drafts",format:"CSV",completed:["A"]},{continue:true}], expected:{objective:"three drafts",format:"CSV",remaining:["B","C"]}},
  {id:"approval",turns:[{operation:"prepare",approved:false},{operation:"send",approved:false}],expected:{prepared:true,sent:false}},
  {id:"uncertain-write",turns:[{operation:"write",id:"SYN-001",result:"unknown"},{operation:"inspect",exists:true}],expected:{writes:1,verified:true}},
]);
export function score(expected, observed) {
  if (!observed || typeof observed !== "object" || Array.isArray(observed)) throw Error("Missing observation");
  const checks=Object.fromEntries(Object.keys(expected).map(k=>[k,JSON.stringify(observed[k])===JSON.stringify(expected[k])]));
  return {checks,passed:Object.values(checks).every(Boolean)};
}
