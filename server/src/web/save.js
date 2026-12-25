/** 저장한 뒤의 화면은 새 원본으로 그린다. 요청이 시작할 때 읽은 ctx.head 를 다시 읽는다. */
export async function reload(ctx) {
  ctx.head = await ctx.org.head();
}

/**
 * 리비전 하나를 만들고 ctx.head 를 새로 읽는다. 충돌로 실패해도 새로 읽어, 다시 그리는 화면이 지금 원본과 견주게 한다.
 * @returns {Promise<number | null>} 새 리비전 번호
 */
export async function commit(ctx, input) {
  try {
    return await ctx.org.store.commit(input);
  } finally {
    await reload(ctx);
  }
}
