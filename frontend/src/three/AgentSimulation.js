import * as THREE from "three";
import PF from "pathfinding";

const AGENT_TAG   = "agent-mesh";
const AGENT_SPEED = 0.04;

// Module-level state
let _agents  = [];
let _scene   = null;
let _running = false;

/**
 * startAgents()
 * Call this once to spawn agents.
 * Agents are updated every frame by calling updateAgents()
 * from the THREE.js animation loop in App.jsx.
 */
export function startAgents(scene, gridData, exitCell, agentCount = 5) {
    stopAgents(scene);

    if (!gridData || !exitCell) {
        console.warn("AgentSimulation: missing gridData or exitCell");
        return;
    }

    _scene   = scene;
    _running = true;

    const { grid, rows, cols } = gridData;

    // floorY from gridData — this is the KEY fix
    const floorY = gridData.floorY ?? 0;

    // Collect walkable, non-fire cells
    const walkable = [];
    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
            if (grid[r][c].walkable && !grid[r][c].fireLevel)
                walkable.push({ r, c });

    if (walkable.length < agentCount) {
        console.warn("AgentSimulation: not enough walkable cells");
        return;
    }

    // Shuffle and pick starts
    const starts = _shuffle([...walkable]).slice(0, agentCount);

    const colors = [
        0x00ccff, 0x00ff88, 0xffcc00, 0xff66ff,
        0xff8800, 0x66ffcc, 0xff4444, 0x44ff44,
        0x4444ff, 0xffffff
    ];

    _agents = starts.map((start, i) => {
        const path = _computePath(gridData, start, exitCell);
        const cell = grid[start.r][start.c];
        if (!path.length) return null;

        // Agent body — sphere
        const geo  = new THREE.SphereGeometry(0.22, 8, 8);
        const mat  = new THREE.MeshLambertMaterial({
            color: colors[i % colors.length]
        });
        const mesh = new THREE.Mesh(geo, mat);

        // Position on correct floor using floorY
        mesh.position.set(cell.worldX, floorY + 0.3, cell.worldZ);
        mesh.userData.tag   = AGENT_TAG;
        mesh.userData.color = colors[i % colors.length];
        scene.add(mesh);

        return {
            mesh,
            path,
            pathIndex: 0,
            gridData,
            exitCell,
            floorY,
            reached:  false
        };
    }).filter(Boolean);

    console.log(`AgentSimulation: spawned ${_agents.length} agents on floor (y=${floorY})`);
}

/**
 * updateAgents()
 * MUST be called every frame from the animation loop in App.jsx.
 * Without this call agents never move.
 */
export function updateAgents() {
    if (!_running || !_agents.length) return;

    _agents.forEach(agent => {
        if (agent.reached) return;

        const entry = agent.path[agent.pathIndex];
        if (!entry) { agent.reached = true; return; }

        const [col, row] = entry;
        const cell = agent.gridData.grid[row]?.[col];
        if (!cell) { agent.reached = true; return; }

        // Reroute if cell is on fire
        if (cell.fireLevel > 0) {
            const currentCell = _getAgentCell(agent);
            const newPath = _computePath(agent.gridData, currentCell, agent.exitCell);
            if (newPath.length > 0) {
                agent.path      = newPath;
                agent.pathIndex = 0;
            } else {
                agent.reached = true;
            }
            return;
        }

        // Target world position on this floor
        const target = new THREE.Vector3(
            cell.worldX,
            agent.floorY + 0.3,
            cell.worldZ
        );

        const current = agent.mesh.position;
        const dist    = current.distanceTo(target);

        // Slow down in crowded cells
        const occupancy = _getCellOccupancy(col, row);
        const speed     = AGENT_SPEED / Math.max(1, occupancy * 0.6);

        if (dist < speed + 0.05) {
            agent.mesh.position.copy(target);
            agent.pathIndex++;

            if (agent.pathIndex >= agent.path.length) {
                agent.reached = true;
                // Flash white on reaching exit
                agent.mesh.material.color.set(0xffffff);
            }
        } else {
            const dir = target.clone().sub(current).normalize();
            agent.mesh.position.addScaledVector(dir, speed);
            // Face direction of travel
            const lookTarget = agent.mesh.position.clone().add(dir);
            agent.mesh.lookAt(lookTarget);
        }
    });
}

export function stopAgents(scene) {
    _running = false;
    _agents  = [];
    if (!scene) return;
    const dead = [];
    scene.traverse(o => {
        if (o.userData?.tag === AGENT_TAG) dead.push(o);
    });
    dead.forEach(o => {
        o.geometry?.dispose();
        o.material?.dispose();
        scene.remove(o);
    });
}

export function areAgentsRunning() {
    return _running && _agents.some(a => !a.reached);
}

// ── PRIVATE ───────────────────────────────────────────────────

function _computePath(gridData, start, exitCell) {
    const { grid, cols, rows } = gridData;

    const pfGrid = new PF.Grid(cols, rows);
    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
            if (!grid[r][c].walkable || (grid[r][c].fireLevel ?? 0) > 3)
                pfGrid.setWalkableAt(c, r, false);

    const sc = _nearestWalkable(start.c,        start.r,        grid, cols, rows);
    const ec = _nearestWalkable(exitCell.col,    exitCell.row,   grid, cols, rows);
    if (!sc || !ec) return [];

    const finder = new PF.AStarFinder({ allowDiagonal: false });
    return finder.findPath(sc.c, sc.r, ec.c, ec.r, pfGrid);
}

function _getAgentCell(agent) {
    const pos              = agent.mesh.position;
    const { minX, minZ, cellSize } = agent.gridData;
    return {
        c: Math.floor((pos.x - minX) / cellSize),
        r: Math.floor((pos.z - minZ) / cellSize)
    };
}

function _getCellOccupancy(col, row) {
    return _agents.filter(a => {
        if (a.reached || !a.path.length) return false;
        const e = a.path[a.pathIndex];
        return e && e[0] === col && e[1] === row;
    }).length;
}

function _nearestWalkable(c, r, grid, cols, rows) {
    if (r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c].walkable)
        return { c, r };
    for (let d = 1; d < 8; d++)
        for (let dr = -d; dr <= d; dr++)
            for (let dc = -d; dc <= d; dc++) {
                const nr = r+dr, nc = c+dc;
                if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && grid[nr][nc].walkable)
                    return { c: nc, r: nr };
            }
    return null;
}

function _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}