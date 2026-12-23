import { expect, test } from 'vitest'
import { bestVoice } from '../src/ui/caller'
const v = (name: string, lang = 'en-GB', localService = true) => ({ name, lang, localService })

test('the caller is the same British man whatever order or extras a browser lists', () => {
  const brave = [v('Samantha', 'en-US'), v('Daniel'), v('Kate')], firefox = [v('Martha'), v('Kate'), v('Arthur'), v('Samantha', 'en-US'), v('Daniel')]
  expect([bestVoice(brave)!.name, bestVoice(firefox)!.name]).toEqual(['Daniel', 'Daniel'])
  expect(bestVoice([v('Google UK English Female', 'en-GB', false), v('Google UK English Male', 'en-GB', false)])!.name).toBe('Google UK English Male')
  expect(bestVoice([v('Daniel'), v('Daniel (Enhanced)')])!.name).toBe('Daniel (Enhanced)')
  expect(bestVoice([v('Alex', 'en-US'), v('Kate')])!.name).toBe('Kate')
  expect(bestVoice([])).toBeUndefined()
})
