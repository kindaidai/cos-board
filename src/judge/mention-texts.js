function* askTexts(asks){
  for(const ask of asks??[]){
    if(typeof ask.question==='string')yield ask.question;
    for(const choice of ask.choices??[])if(typeof choice.text==='string')yield choice.text;
    if(typeof ask.body==='string')yield ask.body;
  }
}

export function* boardMentionTexts(board){
  for(const turn of board.turns){
    if(typeof turn.summary==='string')yield turn.summary;
    if(typeof turn.question==='string')yield turn.question;
    for(const option of turn.options??[])if(typeof option==='string')yield option;
  }
  yield* askTexts(board.cosAsks.asks);
  for(const column of board.columns)for(const card of column.cards)yield* askTexts(card.asks);
  for(const draft of board.drafts)yield* askTexts(draft.asks);
}
