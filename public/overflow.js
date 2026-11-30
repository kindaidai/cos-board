// スクロールの残りを表示だけに使い、回答や本文の状態を変更しない。
export function overflowEdges({scrollHeight,clientHeight,scrollTop}) {
  return {top:scrollTop>1,bottom:scrollHeight-clientHeight-scrollTop>1};
}
export function observeOverflow(element,{ResizeObserver=globalThis.ResizeObserver}={}) {
  const update=()=>{
    const edges=overflowEdges(element);
    element.classList.toggle('overflow-top',edges.top);
    element.classList.toggle('overflow-bottom',edges.bottom);
  };
  const observer=ResizeObserver?new ResizeObserver(update):null;
  observer?.observe(element);
  for(const child of element.children)observer?.observe(child);
  for(const event of ['scroll','toggle','input'])element.addEventListener(event,update,true);
  globalThis.window?.addEventListener('resize',update);
  update();
  return ()=>{
    observer?.disconnect();
    for(const event of ['scroll','toggle','input'])element.removeEventListener(event,update,true);
    globalThis.window?.removeEventListener?.('resize',update);
  };
}
