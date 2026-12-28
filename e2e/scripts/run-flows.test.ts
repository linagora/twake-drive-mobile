import { spawnSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

// A loaded runner needs more than a second to run a flow that is meant to pass.
jest.setTimeout(30000)

const SCRIPT = path.join(__dirname, 'run-flows.sh')

// The fake maestro hangs or fails according to the flow's file name. A marker
// file per flow tells a first attempt from a second one.
const FAKE_MAESTRO = `#!/usr/bin/env bash
flow="\${@: -1}"
name="$(basename "$flow" .yaml)"
echo "$name" >>"$FAKE_STATE/maestro.log"
prev=
for arg in "$@"; do [ "$prev" = --output ] && echo '<testsuites/>' >"$arg"; prev="$arg"; done
case "$name" in
  hang-once)
    if [ ! -e "$FAKE_STATE/$name" ]; then touch "$FAKE_STATE/$name"; exec sleep 60; fi ;;
  hang-twice*) exec sleep 60 ;;
  fail) exit 1 ;;
  signBackIn) [ -z "\${FAIL_SIGN_BACK_IN:-}" ] || exit 1 ;;
esac
exit 0
`

// Logs every call, answers the boot probe the driver reset waits on, and keeps
// the app on one pid for the unreadable-share check.
const FAKE_ADB = `#!/usr/bin/env bash
echo "$*" >>"$FAKE_STATE/adb.log"
case "$*" in *sys.boot_completed*) echo 1 ;; *'pidof com.linagora.twakedrive'*) echo 4242 ;; esac
exit 0
`

const FAKE_OK = '#!/usr/bin/env bash\nexit 0\n'

let tmp: string

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'run-flows-'))
  const bin = path.join(tmp, 'bin')
  fs.mkdirSync(bin)
  fs.mkdirSync(path.join(tmp, 'state'))
  fs.mkdirSync(path.join(tmp, 'flows'))
  fs.writeFileSync(path.join(bin, 'maestro'), FAKE_MAESTRO, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'adb'), FAKE_ADB, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'docker'), FAKE_OK, { mode: 0o755 })
  // A stack on localhost must not get the clients the runner registers.
  fs.writeFileSync(path.join(bin, 'curl'), '#!/usr/bin/env bash\nexit 1\n', { mode: 0o755 })
})

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

function runFlow(name: string, env: Record<string, string> = {}) {
  const flow = path.join(tmp, 'flows', `${name}.yaml`)
  fs.writeFileSync(flow, 'appId: com.example\n---\n- launchApp\n')
  const result = spawnSync('bash', [SCRIPT, flow], {
    encoding: 'utf8',
    env: {
      ...process.env,
      ...env,
      // maestro.sh puts $HOME/.maestro/bin first: an empty HOME keeps a real maestro out.
      HOME: tmp,
      PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`,
      FAKE_STATE: path.join(tmp, 'state'),
      REPORTS_DIR: path.join(tmp, 'reports'),
      E2E_FLOW_TIMEOUT: '3s',
      INSTANCE_DOMAIN: 'alice.example',
      INSTANCE_PASSPHRASE: 'secret',
      STACK_CONTAINER: 'stack'
    }
  })
  const report = (file: string) => fs.readFileSync(path.join(tmp, 'reports', file), 'utf8')
  const adbCalls = () => fs.readFileSync(path.join(tmp, 'state', 'adb.log'), 'utf8')
  const flowsRun = () =>
    fs
      .readFileSync(path.join(tmp, 'state', 'maestro.log'), 'utf8')
      .trim()
      .split('\n')
  const reports = () => fs.readdirSync(path.join(tmp, 'reports'))
  return { status: result.status, out: result.stdout, report, adbCalls, flowsRun, reports }
}

describe('run-flows.sh', () => {
  it('retries a flow that hangs once and reports it as passed on retry', () => {
    const { status, out, report, adbCalls } = runFlow('hang-once')

    expect(status).toBe(0)
    expect(adbCalls()).toContain('forward --remove-all')
    expect(adbCalls()).toContain('shell am force-stop dev.mobile.maestro.test')
    expect(out).toContain('[Retried] hang-once (timed out after 3s)')
    expect(out).toContain('| hang-once | 🔁 passed on retry')
    expect(report('hang-once.attempt1.xml')).toContain('<skipped message="timed out after 3s"/>')
  })

  it('fails a flow that hangs twice', () => {
    const { status, out, report } = runFlow('hang-twice')

    expect(status).not.toBe(0)
    expect(out).toContain('[Timed out twice] hang-twice')
    expect(out).toContain('| hang-twice | ❌ timed out twice')
    expect(report('hang-twice.xml')).toContain('<failure message="timed out after 3s"/>')
  })

  it('does not retry an assertion failure', () => {
    const { status, out } = runFlow('fail')

    expect(status).not.toBe(0)
    expect(out).not.toContain('[Retried]')
    expect(out).toContain('| fail | ❌ |')
  })

  it('signs the app back in after a failed flow, without a report of its own', () => {
    const { status, out, flowsRun, reports } = runFlow('fail')

    expect(status).not.toBe(0)
    expect(out).toContain('| fail | ❌ |')
    expect(flowsRun().slice(-2)).toEqual(['fail', 'signBackIn'])
    expect(reports().filter(file => file.includes('sign-back-in'))).toEqual([])
  })

  it('leaves the app as it is after a flow that passes', () => {
    const { flowsRun } = runFlow('pass')

    expect(flowsRun()).not.toContain('signBackIn')
  })

  it('reports the same failures when signing back in fails', () => {
    const signedBackIn = runFlow('fail')
    const notSignedBackIn = runFlow('fail', { FAIL_SIGN_BACK_IN: '1' })

    expect(notSignedBackIn.out).toContain(
      '::warning::the app could not be signed back in after fail'
    )
    expect(notSignedBackIn.status).toBe(signedBackIn.status)
    expect(notSignedBackIn.out).toContain('### E2E android: 2 passed (0 on retry), 1 failed')
    expect(signedBackIn.out).toContain('### E2E android: 2 passed (0 on retry), 1 failed')
  })

  it('does not sign the app back in on iOS', () => {
    const { status, flowsRun } = runFlow('fail', { PLATFORM: 'ios' })

    expect(status).not.toBe(0)
    expect(flowsRun()).toContain('fail')
    expect(flowsRun()).not.toContain('signBackIn')
  })

  it('keeps the resumed activity and the system log of a failed flow', () => {
    const { report, adbCalls } = runFlow('fail')

    expect(adbCalls()).toContain('shell dumpsys activity activities')
    expect(adbCalls()).toContain('logcat -d -t 3000 Maestro:S')
    expect(() => report('fail.android.log')).not.toThrow()
  })

  it('escapes the flow name in the report', () => {
    const { report } = runFlow('hang-twice&<x>')

    expect(report('hang-twice&<x>.xml')).toContain('classname="hang-twice&amp;&lt;x&gt;"')
  })
})
