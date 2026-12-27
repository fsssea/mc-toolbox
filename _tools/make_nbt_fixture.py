#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""造一个「键全」的测试存档，用来看 level.dat 每个键的译名显示对不对。
Bedrock 的 level.dat 是小端 NBT（little-endian），和应用里的读取方式一致。
"""
import struct, zipfile, os, io

class W:
    def __init__(self):
        self.b = io.BytesIO()
    def tag(self, t, name):
        self.b.write(bytes([t])); self.s(name)
    def s(self, v):
        d = v.encode('utf8'); self.b.write(struct.pack('<H', len(d))); self.b.write(d)
    def i(self, v): self.b.write(struct.pack('<i', v))
    def l(self, v): self.b.write(struct.pack('<q', v))
    def f(self, v): self.b.write(struct.pack('<f', v))
    def by(self, v): self.b.write(struct.pack('<b', v))

def build():
    w = W()
    w.by(10); w.s('')                     # root TAG_Compound, 空名字
    def STR(k, v): w.tag(8, k); w.s(v)
    def INT(k, v): w.tag(3, k); w.i(v)
    def LNG(k, v): w.tag(4, k); w.l(v)
    def BYT(k, v): w.tag(1, k); w.by(v)
    def FLT(k, v): w.tag(5, k); w.f(v)
    def INTLIST(k, arr):
        w.tag(9, k); w.by(3); w.i(len(arr))
        for x in arr: w.i(x)

    STR('BiomeOverride', '')
    BYT('CenterMapsToOrigin', 0)
    BYT('ConfirmedPlatformLockedContent', 0)
    INT('Difficulty', 2)
    STR('FlatWorldLayers', '')
    INT('ForceGameType', 0)
    INT('GameType', 1)
    INT('Generator', 1)
    STR('InventoryVersion', '1.21.50')
    BYT('LANBroadcast', 1)
    BYT('LANBroadcastIntent', 1)
    LNG('LastPlayed', 1766200000000)
    STR('LevelName', 'NBT译名测试世界')
    INT('LimitedWorldOriginX', -160); INT('LimitedWorldOriginY', 0); INT('LimitedWorldOriginZ', -160)
    INTLIST('MinimumCompatibleClientVersion', [1, 21, 50, 0])
    BYT('MultiplayerGame', 1); BYT('MultiplayerGameIntent', 1)
    INT('NetherScale', 8)
    INT('NetworkVersion', 686)
    INT('Platform', 2)
    INT('PlatformBroadcastIntent', 3)
    BYT('PlayerHasDied', 0)
    LNG('RandomSeed', 123456789)
    BYT('SpawnV1Villagers', 0)
    INT('SpawnX', 12); INT('SpawnY', 64); INT('SpawnZ', -7)
    INT('StorageVersion', 10)
    LNG('Time', 6090)
    INT('WorldVersion', 1)
    INT('XBLBroadcastIntent', 3)

    # abilities 复合标签（玩家权限那堆）
    w.tag(10, 'abilities')
    BYT('build', 1); BYT('mine', 1); BYT('doorsandswitches', 1); BYT('opencontainers', 1)
    BYT('attackplayers', 1); BYT('attackmobs', 1); BYT('op', 1); BYT('teleport', 1)
    BYT('invulnerable', 0); BYT('flying', 1); BYT('mayfly', 1); BYT('instabuild', 1); BYT('lightning', 1)
    FLT('flySpeed', 0.05); FLT('walkSpeed', 0.1); FLT('verticalFlySpeed', 1.0)
    INT('permissionsLevel', 1); INT('playerPermissionsLevel', 1)
    w.by(0)                                # abilities 结束

    BYT('allowAnonymousBlockDropsInEditorWorlds', 0)
    STR('baseGameVersion', '1.21.50')
    BYT('bonusChestEnabled', 0); BYT('bonusChestSpawned', 0)
    BYT('cheatsEnabled', 1)
    BYT('commandblockoutput', 1); BYT('commandblocksenabled', 1); BYT('commandsEnabled', 1)
    LNG('currentTick', 6090)
    BYT('daylightCycle', 1)
    BYT('doentitydrops', 1); BYT('dofiretick', 1); BYT('doimmediaterespawn', 0); BYT('doinsomnia', 1)
    BYT('domobloot', 1); BYT('domobspawning', 1); BYT('dotiledrops', 1); BYT('doweathercycle', 1)
    BYT('drowningdamage', 1); BYT('falldamage', 1); BYT('firedamage', 1)
    BYT('educationFeaturesEnabled', 0)

    w.tag(10, 'experiments')
    BYT('experiments_ever_used', 1); BYT('saved_with_toggled_experiments', 0)
    w.by(0)

    BYT('immutableWorld', 0)
    BYT('isFromLockedTemplate', 0); BYT('isFromWorldTemplate', 0)
    BYT('isSingleUseWorld', 0); BYT('isWorldTemplateOptionLocked', 0)
    BYT('keepinventory', 0)
    INTLIST('lastOpenedWithVersion', [1, 21, 50, 0])
    FLT('lightningLevel', 0.0); INT('lightningTime', 0)
    INT('limitedWorldDepth', 16); INT('limitedWorldWidth', 16)
    INT('maxcommandchainlength', 10000); INT('functioncommandlimit', 10000)
    BYT('mobgriefing', 1); BYT('naturalregeneration', 1)
    INT('playersSleepingPercentage', 100)
    BYT('pvp', 1)
    FLT('rainLevel', 0.0); INT('rainTime', 12000)
    INT('randomtickspeed', 1)
    BYT('recipesunlock', 1)
    BYT('requiresCopiedPackRemovalCheck', 0)
    BYT('respawnblocksexplode', 1)
    BYT('sendcommandfeedback', 1)
    INT('serverChunkTickRange', 4)
    BYT('showcoordinates', 1); BYT('showdeathmessages', 1); BYT('showtags', 1)
    INT('spawnradius', 5)
    BYT('startWithMapEnabled', 0)
    BYT('texturePacksRequired', 0)
    BYT('tntexplodes', 1)
    BYT('useMsaGamertagsOnly', 0)
    INT('worldStartCount', 3)

    w.tag(10, 'world_policies')
    w.by(0)

    STR('prid', '')
    BYT('eduOffer', 0)
    INT('MolangVersion', 6)
    BYT('isEditorWorld', 0)
    w.by(0)                                # root 结束
    return w.b.getvalue()

def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(root, 'tests', 'fixtures', 'NBT译名测试世界.mcworld')
    lvl = build()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('level.dat', lvl)
        z.writestr('levelname.txt', 'NBT译名测试世界')
        z.writestr('db/CURRENT', b'MANIFEST-000001\n')
        z.writestr('db/MANIFEST-000001', b'\x00' * 14)
    print('wrote', out, os.path.getsize(out), 'B  level.dat', len(lvl), 'B')

if __name__ == '__main__':
    main()
