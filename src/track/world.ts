import * as THREE from 'three';
import { Track, ROAD_HALF } from './core';
import { buildRoad, type RoadBuild } from './road';
import { buildTerrain, type TerrainBuild } from './terrain';
import { buildStructures, type StructuresBuild } from './structures';
import { SkySystem, type LightingState } from './sky';
import type { Quality, Settings } from '../types';

export class World {
  readonly track: Track;
  readonly sky: SkySystem;
  readonly road: RoadBuild;
  readonly terrain: TerrainBuild;
  readonly structures: StructuresBuild;
  readonly group: THREE.Group;
  readonly lampLights: THREE.PointLight[] = [];
  lighting!: LightingState;
  private quality: Quality = 'high';
  private lampIntensity = 0;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.track = new Track();
    this.group = new THREE.Group();
    this.group.name = 'world';
    scene.add(this.group);

    this.sky = new SkySystem(renderer, scene);
    this.road = buildRoad(this.track);
    this.group.add(this.road.group);
    this.terrain = buildTerrain(this.track);
    this.group.add(this.terrain.group);
    this.structures = buildStructures(this.track, this.terrain.heightAt);
    this.group.add(this.structures.group);

    // Pool of real point lights that follow the lamps nearest the car
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffc88c, 0, 34, 2);
      l.castShadow = false;
      this.group.add(l);
      this.lampLights.push(l);
    }
    this.sky.initPMREM(renderer);
  }

  applySettings(settings: Settings): void {
    this.lighting = this.sky.update(settings.timeMinutes, settings.weather);
    this.road.setWetness(this.lighting.wetness);
    this.sky.setShadowQuality(settings.quality);
    this.quality = settings.quality;
    this.structures.setNight(this.lighting.lightsOn, this.lighting.nightFactor);
    this.scene.environmentIntensity = settings.quality === 'medium' ? 0.55 : settings.quality === 'ultra' ? 0.95 : 0.75;
    this.sky.refreshEnvironment(true);
  }

  update(dt: number, cameraPos: THREE.Vector3, focus: THREE.Vector3): void {
    this.sky.updateTime(dt, this.lighting.rain, cameraPos);
    this.sky.followPoint(focus);

    const on = this.lighting.lightsOn;
    // Choose the six lamps closest to the car
    const src = this.structures.lampPositions;
    const idx: { i: number; d: number }[] = [];
    for (let i = 0; i < src.length; i++) {
      idx.push({ i, d: src[i].distanceToSquared(focus) });
    }
    idx.sort((a, b) => a.d - b.d);
    const wetBoost = 1 + this.lighting.wetness * 0.3;
    for (let k = 0; k < this.lampLights.length; k++) {
      const L = this.lampLights[k];
      const e = idx[k];
      if (!e || on < 0.015) {
        L.intensity = 0;
        continue;
      }
      L.position.copy(src[e.i]);
      // Ease in/out for lamps entering the active pool
      L.intensity = on * 95 * wetBoost;
    }
    this.lampIntensity = on;
  }

  resetCameraFog(): void {
    /* fog is managed by SkySystem */
  }

  get roadHalf(): number {
    return ROAD_HALF;
  }
}
