export const at='2026-12-01T01:23:08Z', now=new Date('2026-12-01T03:00:00Z');
export const record=(extra={})=>({id:'C0DEMO0001:1796088188.247079',to:'me',group:null,from:'山田 太郎',channel:'#demo-ops',thread:null,external:false,postedAt:at,postedUntil:null,count:1,needs:null,needsReason:null,assessment:null,summary:null,related:null,url:'https://example.slack.com/archives/C0DEMO0001/p1796088188247079',replied:false,reacted:false,updatedAt:at,...extra});
export const line=(extra={})=>JSON.stringify({v:1,at,...record(),...extra});
export const source=(records=[],extra={})=>({kind:'list',records,errors:[],fileProblems:[],newest:'2026-12-01.jsonl',...extra});
export const item=(extra={})=>record({seen:false,handled:false,reference:false,...extra});
export const feed=(items=[item()],extra={})=>({ok:true,items,omitted:0,problems:[],problemCount:0,canMark:true,markBlocked:null,...extra});
