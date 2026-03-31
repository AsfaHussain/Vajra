import * as THREE from "three";
import PF from "pathfinding";

const MARKER_TAG = "path-marker";

export function findPath(gridData, startWorld, endWorld) {
    if (!gridData) return [];

    const { grid, cols, rows } = gridData;

    const pfGrid = new PF.Grid(cols, rows);
    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
            if (!grid[r][c].walkable)
                pfGrid.setWalkableAt(c, r, false);

    const startCell = _worldToCell(startWorld, gridData);
    const endCell   = _worldToCell(endWorld,   gridData);
    if (!startCell || !endCell) return [];

    const sc = _nearestWalkable(startCell, grid, cols, rows);
    const ec = _nearestWalkable(endCell,   grid, cols, rows);
    if (!sc || !ec) return [];

    const finder = new PF.AStarFinder({ allowDiagonal: false });
    return finder.findPath(sc.col, sc.row, ec.col, ec.row, pfGrid);
}

export function pathToWorld(path, gridData, floorY = 0) {
    if (!path || path.length === 0) return [];
    return path.map(([col, row]) => {
        const cell = gridData.grid[row][col];
        return new THREE.Vector3(cell.worldX, floorY + 0.15, cell.worldZ);
    });
}

export function drawPath(scene, worldPoints) {
    clearPath(scene);
    if (!worldPoints || worldPoints.length < 2) return;

    const geo  = new THREE.BufferGeometry().setFromPoints(worldPoints);
    const mat  = new THREE.LineBasicMaterial({ color: 0x00ff88, linewidth: 2 });
    const line = new THREE.Line(geo, mat);
    line.name         = "path-line";
    line.userData.tag = MARKER_TAG;
    scene.add(line);

    worldPoints.forEach((pt, i) => {
        if (i % 3 !== 0) return;
        const dotGeo = new THREE.SphereGeometry(0.1, 6, 6);
        const dotMat = new THREE.MeshBasicMaterial({ color: 0x00ff88 });
        const dot    = new THREE.Mesh(dotGeo, dotMat);
        dot.position.copy(pt);
        dot.userData.tag = MARKER_TAG;
        scene.add(dot);
    });
}

export function placeStartMarker(scene, position) {
    _clearMarkerByName(scene, "start-marker");
    _clearMarkerByName(scene, "start-ring");

    const geo  = new THREE.CylinderGeometry(0.2, 0.2, 1.5, 8);
    const mat  = new THREE.MeshLambertMaterial({ color: 0x00cc44 });
    const mesh = new THREE.Mesh(geo, mat);

    mesh.position.set(position.x, position.y + 0.75, position.z);
    mesh.name         = "start-marker";
    mesh.userData.tag = MARKER_TAG;
    scene.add(mesh);

    const ringGeo = new THREE.RingGeometry(0.3, 0.5, 16);
    const ringMat = new THREE.MeshBasicMaterial({
        color: 0x00ff44, transparent: true,
        opacity: 0.7, side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x   = -Math.PI / 2;
    ring.position.set(position.x, position.y + 0.05, position.z);
    ring.name         = "start-ring";
    ring.userData.tag = MARKER_TAG;
    scene.add(ring);
}

export function placeEndMarker(scene, position) {
    _clearMarkerByName(scene, "end-marker");
    _clearMarkerByName(scene, "end-ring");

    const geo  = new THREE.CylinderGeometry(0.2, 0.2, 1.5, 8);
    const mat  = new THREE.MeshLambertMaterial({ color: 0xff3333 });
    const mesh = new THREE.Mesh(geo, mat);

    mesh.position.set(position.x, position.y + 0.75, position.z);
    mesh.name         = "end-marker";
    mesh.userData.tag = MARKER_TAG;
    scene.add(mesh);

    const ringGeo = new THREE.RingGeometry(0.3, 0.5, 16);
    const ringMat = new THREE.MeshBasicMaterial({
        color: 0xff4444, transparent: true,
        opacity: 0.7, side: THREE.DoubleSide
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x   = -Math.PI / 2;
    ring.position.set(position.x, position.y + 0.05, position.z);
    ring.name         = "end-ring";
    ring.userData.tag = MARKER_TAG;
    scene.add(ring);
}

export function clearPath(scene) {
    if (!scene) return;
    const dead = [];
    scene.traverse(o => {
        if (o.userData?.tag === MARKER_TAG) dead.push(o);
    });
    dead.forEach(o => {
        o.geometry?.dispose();
        o.material?.dispose();
        scene.remove(o);
    });
}

function _worldToCell(worldPos, gridData) {
    const { minX, minZ, cellSize, cols, rows } = gridData;
    const col = Math.floor((worldPos.x - minX) / cellSize);
    const row = Math.floor((worldPos.z - minZ) / cellSize);
    if (col < 0 || col >= cols || row < 0 || row >= rows) return null;
    return { col, row };
}

function _nearestWalkable(cell, grid, cols, rows) {
    if (grid[cell.row][cell.col].walkable) return cell;
    for (let d = 1; d < 6; d++) {
        for (let dr = -d; dr <= d; dr++) {
            for (let dc = -d; dc <= d; dc++) {
                const nr = cell.row + dr;
                const nc = cell.col + dc;
                if (
                    nr >= 0 && nr < rows &&
                    nc >= 0 && nc < cols &&
                    grid[nr][nc].walkable
                ) return { col: nc, row: nr };
            }
        }
    }
    return null;
}

function _clearMarkerByName(scene, name) {
    const obj = scene.getObjectByName(name);
    if (obj) {
        obj.geometry?.dispose();
        obj.material?.dispose();
        scene.remove(obj);
    }
}