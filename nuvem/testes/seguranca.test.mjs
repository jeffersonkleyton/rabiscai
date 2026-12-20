import test from 'node:test'
import assert from 'node:assert/strict'
import { chaveDoLimite } from '../src/seguranca.mjs'

test('IPv4 fica como veio', () => {
  assert.equal(chaveDoLimite('203.0.113.7'), '203.0.113.7')
  assert.equal(chaveDoLimite(null), 'sem-ip')
})

test('IPv6 usa só a rede /64, com :: expandido', () => {
  const mesma = ['2001:db8:1:2::1', '2001:db8:1:2:ffff:ffff:ffff:ffff', '2001:0DB8:0001:0002:0:0:0:9', '2001:db8:1:2::']
  for (const ip of mesma) assert.equal(chaveDoLimite(ip), '2001:db8:1:2::/64', ip)
  assert.equal(chaveDoLimite('2001:db8::1'), '2001:db8:0:0::/64')
  assert.equal(chaveDoLimite('::1'), '0:0:0:0::/64')
  assert.equal(chaveDoLimite('2001:db8:1::2:3:4'), '2001:db8:1:0::/64')
  assert.equal(chaveDoLimite('fe80::1%en0'), 'fe80:0:0:0::/64')
  assert.notEqual(chaveDoLimite('2001:db8:1:3::1'), chaveDoLimite('2001:db8:1:2::1'))
})

test('IPv4 dentro de IPv6 vira o próprio IPv4', () => {
  assert.equal(chaveDoLimite('::ffff:203.0.113.7'), '203.0.113.7')
  assert.notEqual(chaveDoLimite('::ffff:203.0.113.8'), chaveDoLimite('::ffff:203.0.113.7'))
})

test('Endereço malformado não derruba o pedido', () => {
  for (const ip of ['1::2::3', '1:2:3:4:5:6:7:8::9', '1:2:3', 'zz::1']) assert.equal(chaveDoLimite(ip), ip)
})
