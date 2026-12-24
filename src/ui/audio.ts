let ctx: AudioContext | null = null
/** The one audio output of the app. */
export const audio = () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); return ctx }
