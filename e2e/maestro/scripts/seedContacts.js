// Creates COUNT contacts named `${PREFIX} 1` to `${PREFIX} n`, reachable at
// `${prefix}-n@example.com`, and records them for cleanup.js. Each one lands
// in `output.contacts` as { name, email }, in order.
// The run passes STACK_URL, STACK_HOST and STACK_TOKEN (e2e/scripts/run-flows.sh).

const headers = {
  Authorization: 'Bearer ' + STACK_TOKEN,
  Host: STACK_HOST,
  'Content-Type': 'application/json'
}
const suffix = Math.random().toString(36).slice(2, 7)
output.contacts = []

for (let i = 1; i <= Number(COUNT); i++) {
  const name = PREFIX + ' ' + suffix + ' ' + i
  const email = (PREFIX + '-' + suffix + '-' + i).toLowerCase() + '@example.com'
  const response = http.post(STACK_URL + '/data/io.cozy.contacts/', {
    headers: headers,
    body: JSON.stringify({
      fullname: name,
      name: { givenName: PREFIX, familyName: suffix + ' ' + i },
      email: [{ address: email, primary: true }]
    })
  })
  if (!response.ok) {
    throw new Error('seeding ' + name + ' failed: ' + response.status + ' ' + response.body)
  }
  const created = JSON.parse(response.body)
  output.contacts.push({ name: name, email: email })
  output.seededContacts = (output.seededContacts || []).concat([
    { id: created.id, rev: created.rev }
  ])
}
