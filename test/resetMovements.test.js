const assert = require('assert')
const { EventEmitter } = require('events')
const { test } = require('node:test')
const mcData = require('minecraft-data')('1.16.4')
const { Vec3 } = require('vec3')
const { CollectBlock } = require('../lib/CollectBlock')

function createMockBot (initialMovements) {
  const bot = new EventEmitter()
  bot.version = '1.16.4'
  bot.registry = mcData
  bot.entity = { position: new Vec3(0, 64, 0) }
  bot.inventory = {
    emptySlotCount: () => 10,
    items: () => []
  }
  bot.world = {}
  bot.heldItem = null
  bot.tool = {
    equipForBlock: async () => {}
  }
  bot.pathfinder = {
    movements: initialMovements,
    setMovements (m) {
      this.movements = m
    },
    goto: async () => {},
    stop () {}
  }
  return bot
}

function makeFakeDrop (pos, isValid = true) {
  class Entity {
    constructor (position, valid) {
      this.position = position
      this.isValid = valid
    }
  }
  return new Entity(pos, isValid)
}

test('restores previous pathfinder movements after collect finishes', async () => {
  const customMovements = { name: 'custom-user-movements' }
  const bot = createMockBot(customMovements)
  const plugin = new CollectBlock(bot)
  const collectMovements = plugin.movements

  let seenDuringGoto = null
  let seenOnFinishedEvent = null
  const validDrop = makeFakeDrop(new Vec3(1, 64, 0), true)

  bot.pathfinder.goto = async () => {
    seenDuringGoto = bot.pathfinder.movements
    setImmediate(() => bot.emit('entityGone', validDrop))
  }
  bot.once('collectBlock_finished', () => {
    seenOnFinishedEvent = bot.pathfinder.movements
  })

  await plugin.collect(validDrop)

  assert.strictEqual(seenDuringGoto, collectMovements)
  assert.strictEqual(collectMovements.dontMineUnderFallingBlock, false)
  assert.strictEqual(collectMovements.dontCreateFlow, false)
  assert.strictEqual(seenOnFinishedEvent, customMovements)
  assert.strictEqual(bot.pathfinder.movements, customMovements)
})

test('restores previous pathfinder movements when collect throws an error', async () => {
  const customMovements = { name: 'custom-before-error' }
  const bot = createMockBot(customMovements)
  const plugin = new CollectBlock(bot)
  const validDrop = makeFakeDrop(new Vec3(2, 64, 0), true)

  bot.pathfinder.goto = async () => {
    throw new Error('NoPath')
  }

  await assert.rejects(() => plugin.collect(validDrop), /NoPath/)
  assert.strictEqual(bot.pathfinder.movements, customMovements)
})

test('keeps collect movements active across appended tasks and restores at the end', async () => {
  const customMovements = { name: 'custom-before-append' }
  const bot = createMockBot(customMovements)
  const plugin = new CollectBlock(bot)

  const drop1 = makeFakeDrop(new Vec3(1, 64, 0), true)
  const drop2 = makeFakeDrop(new Vec3(5, 64, 0), true)
  let secondTaskPromise = null

  bot.pathfinder.goto = async () => {
    assert.strictEqual(bot.pathfinder.movements, plugin.movements)
    if (secondTaskPromise == null) {
      secondTaskPromise = plugin.collect(drop2, { append: true })
      setImmediate(() => bot.emit('entityGone', drop1))
    } else {
      setImmediate(() => bot.emit('entityGone', drop2))
    }
  }

  await plugin.collect(drop1)
  await secondTaskPromise
  assert.strictEqual(bot.pathfinder.movements, customMovements)
})

test('preserves external movement changes made while collect is running', async () => {
  const customMovements = { name: 'initial' }
  const overrideMovements = { name: 'external-override' }
  const bot = createMockBot(customMovements)
  const plugin = new CollectBlock(bot)

  const drop = makeFakeDrop(new Vec3(1, 64, 1), false)
  bot.inventory.emptySlotCount = () => {
    bot.pathfinder.setMovements(overrideMovements)
    return 10
  }

  await plugin.collect(drop)
  assert.strictEqual(bot.pathfinder.movements, overrideMovements)
})
