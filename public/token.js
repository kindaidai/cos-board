// storage は呼び出し側からタブごとの sessionStorage を渡す。
export function readToken({location,storage,history}) {
  const fragment=location?.hash??'';
  const candidate=new URLSearchParams(fragment.replace(/^#/,'' )).get('token');
  if(candidate&&/^[a-fA-F0-9]{64}$/.test(candidate)) {
    try{storage?.setItem('cos-board-token',candidate);}catch{/* 保存不可でも今のページでは使う */}
    history?.replaceState(null,'',(location.pathname??'/')+(location.search??''));
    return candidate;
  }
  if(candidate!==null)history?.replaceState(null,'',(location.pathname??'/')+(location.search??''));
  try {const saved=storage?.getItem('cos-board-token');return /^[a-fA-F0-9]{64}$/.test(saved??'')?saved:null;}catch{return null;}
}
