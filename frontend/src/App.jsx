import React, { useRef, useEffect, useState } from "react";
import { createScene } from "./three/Scene";
import {
    generateWalls, clearWalls,
    setCameraRef, getWallMeshes,
    getBuildingCenter
} from "./three/WallGenerator";
import { createFPSControls } from "./three/FPSControls";
import { createGrid, debugDrawGrid, removeDebugGrid } from "./three/GridSystem";
import {
    findPath, pathToWorld, drawPath,
    clearPath, placeStartMarker, placeEndMarker
} from "./three/Pathfinding";
import {
    computeVisibility, renderVisibilityOverlay,
    removeVisibilityOverlay, placeObserverMarker,
    removeObserverMarker
} from "./three/Visibility";
import { computeHeatmap, renderHeatmap, removeHeatmap } from "./three/Heatmap";
import { FloorManager, FLOOR_HEIGHT } from "./three/FloorManager";
import {
    startFire, stopFire,
    placeFireMarker, removeFireMarker
} from "./three/FireSimulation";
import {
    startAgents, stopAgents, updateAgents, areAgentsRunning
} from "./three/AgentSimulation";
import { Section, Slider, Btn, Toggle, Legend } from "./components/Controls";
import { checkHealth, uploadBlueprint } from "./api/api";
import CorrectionTools from "./components/CorrectionTools";
import QRSync from "./components/QRSync";
import * as THREE from "three";
import "./App.css";

const MAX_FLOORS = 5;

function App() {
    const mountRef    = useRef(null);
    const sceneRef    = useRef(null);
    const cameraRef   = useRef(null);
    const rendererRef = useRef(null);
    const fpsRef      = useRef(null);
    const controlsRef = useRef(null);
    const floorMgrRef = useRef(null);
    const clickRayRef = useRef(new THREE.Raycaster());
    const startPosRef = useRef(null);
    const endPosRef   = useRef(null);
    const exitCellRef = useRef([]);

    const [status,        setStatus]        = useState("Initializing...");
    const [fpsMode,       setFpsMode]       = useState(false);
    const [activeFloor,   setActiveFloor]   = useState(0);
    const [floorCount,    setFloorCount]    = useState(0);
    const [floorUploads,  setFloorUploads]  = useState({});
    const [viewMode,      setViewMode]      = useState("single");
    const [stairMode,     setStairMode]     = useState(false);
    const [scale,         setScale]         = useState(0.05);
    const [wallH,         setWallH]         = useState(3.0);
    const [showGrid,      setShowGrid]      = useState(false);
    const [showVis,       setShowVis]       = useState(false);
    const [showHeatmap,   setShowHeatmap]   = useState(false);
    const [clickMode,     setClickMode]     = useState("none");
    const [visClickMode,  setVisClickMode]  = useState(false);
    const [exitClickMode, setExitClickMode] = useState(false);
    const [fireClickMode, setFireClickMode] = useState(false);
    const [startSet,      setStartSet]      = useState(false);
    const [endSet,        setEndSet]        = useState(false);
    const [pathFound,     setPathFound]     = useState(null);
    const [observerSet,   setObserverSet]   = useState(false);
    const [exitSet,       setExitSet]       = useState(false);
    const [fireRunning,   setFireRunning]   = useState(false);
    const [agentsRunning, setAgentsRunning] = useState(false);
    const [agentCount,    setAgentCount]    = useState(5);
    const [wBlind,        setWBlind]        = useState(5);
    const [wDist,         setWDist]         = useState(2);
    const [wCorner,       setWCorner]       = useState(3);

    const getFloorY = (idx) =>
        floorMgrRef.current
            ? floorMgrRef.current.getFloorY(idx)
            : idx * FLOOR_HEIGHT;

    // ── EFFECT 1 — scene ONCE ─────────────────────────────────
    useEffect(() => {
        if (!mountRef.current) return;

        const { scene, camera, renderer, controls, cleanup } =
            createScene(mountRef.current);

        sceneRef.current    = scene;
        cameraRef.current   = camera;
        rendererRef.current = renderer;
        controlsRef.current = controls;
        setCameraRef(camera, controls);

        const mgr = new FloorManager(scene);
        floorMgrRef.current = mgr;

        const fps = createFPSControls(
            camera, renderer,
            () => floorMgrRef.current
                ? floorMgrRef.current.getWallMeshes(
                    floorMgrRef.current.activeFloor)
                : []
        );
        fpsRef.current = fps;

        document.addEventListener("pointerlockchange", () => {
            setFpsMode(fps.getIsLocked());
        });

        let animId;
        const animate = () => {
            animId = requestAnimationFrame(animate);
            fps.update();
            updateAgents();
            if (!fps.getIsLocked()) controls.update();
            renderer.render(scene, camera);
        };
        animate();

        checkHealth()
            .then(d => setStatus("✓ " + d.message))
            .catch(() => setStatus("✗ Backend offline — run uvicorn"));

        return () => { cancelAnimationFrame(animId); cleanup(); };
    }, []);

    // ── Upload floor ──────────────────────────────────────────
    const handleFloorUpload = async (floorIndex, file) => {
        if (!file) return;
        setStatus(`Processing floor ${floorIndex}...`);
        try {
            const data = await uploadBlueprint(file);
            if (!data.walls?.length) {
                setStatus(`✗ No walls for floor ${floorIndex}`);
                return;
            }
            const mgr    = floorMgrRef.current;
            const floorY = getFloorY(floorIndex);

            mgr.addFloor(floorIndex, data.walls, scale, wallH);

            const grid = createGrid(data.walls, scale, 0.5, floorY);
            mgr.setGrid(floorIndex, grid);

            setFloorUploads(prev => ({
                ...prev,
                [floorIndex]: {
                    walls: data.walls, count: data.walls.length,
                    fileName: file.name
                }
            }));
            setFloorCount(mgr.getFloorCount());
            switchToFloor(floorIndex);
            setStatus(`✓ Floor ${floorIndex}: ${data.walls.length} walls`);
        } catch (err) {
            setStatus(`✗ Upload failed for floor ${floorIndex}`);
            console.error(err);
        }
    };

    // ── Switch floor ──────────────────────────────────────────
    const switchToFloor = (idx) => {
        const mgr = floorMgrRef.current;
        if (!mgr) return;
        clearOverlays();
        if (viewMode === "single") mgr.isolateFloor(idx);
        else { mgr.showAllFloors(); mgr.activeFloor = idx; }

        const floorY = getFloorY(idx);

        // ✅ Tell FPS controls which floor Y to lock camera to
        if (fpsRef.current?.setFloorY) {
            fpsRef.current.setFloorY(floorY);
        }

        if (cameraRef.current && controlsRef.current) {
            cameraRef.current.position.y = floorY + 18;
            controlsRef.current.target.y = floorY;
            controlsRef.current.update();
        }
        setActiveFloor(idx);
        setStatus(`Floor ${idx} active`);
    };

    const toggleViewMode = () => {
        const mgr  = floorMgrRef.current;
        if (!mgr)  return;
        const next = viewMode === "single" ? "all" : "single";
        if (next === "all") mgr.showAllFloors();
        else mgr.isolateFloor(activeFloor);
        setViewMode(next);
    };

    const clearOverlays = () => {
        if (!sceneRef.current) return;
        clearPath(sceneRef.current);
        removeVisibilityOverlay(sceneRef.current);
        removeObserverMarker(sceneRef.current);
        removeHeatmap(sceneRef.current);
        removeDebugGrid(sceneRef.current);
        _clearExitMarker(sceneRef.current);
        stopFire(sceneRef.current, floorMgrRef.current?.getGrid(activeFloor));
        stopAgents(sceneRef.current);
        removeFireMarker(sceneRef.current);

        startPosRef.current = null;
        endPosRef.current   = null;
        exitCellRef.current = [];

        setStartSet(false);      setEndSet(false);
        setPathFound(null);      setShowVis(false);
        setObserverSet(false);   setShowHeatmap(false);
        setExitSet(false);       setShowGrid(false);
        setClickMode("none");    setVisClickMode(false);
        setExitClickMode(false); setFireClickMode(false);
        setFireRunning(false);   setAgentsRunning(false);
    };

    // ── EFFECT 2 — grid debug ─────────────────────────────────
    useEffect(() => {
        const grid = floorMgrRef.current?.getGrid(activeFloor);
        if (!sceneRef.current || !grid) return;
        showGrid
            ? debugDrawGrid(sceneRef.current, grid, getFloorY(activeFloor))
            : removeDebugGrid(sceneRef.current);
    }, [showGrid, activeFloor]);

    // ── EFFECT 3 — visibility ─────────────────────────────────
    useEffect(() => {
        const grid = floorMgrRef.current?.getGrid(activeFloor);
        if (!sceneRef.current || !grid) return;
        showVis
            ? renderVisibilityOverlay(sceneRef.current, grid, getFloorY(activeFloor))
            : removeVisibilityOverlay(sceneRef.current);
    }, [showVis, activeFloor]);

    // ── EFFECT 4 — heatmap ────────────────────────────────────
    useEffect(() => {
        const grid = floorMgrRef.current?.getGrid(activeFloor);
        if (!showHeatmap || !sceneRef.current || !grid) return;
        computeHeatmap(grid, exitCellRef.current, { wBlind, wDist, wCorner });
        renderHeatmap(sceneRef.current, grid, getFloorY(activeFloor));
    }, [showHeatmap, wBlind, wDist, wCorner, activeFloor]);

    // ── EFFECT 5 — floor click ────────────────────────────────
    useEffect(() => {
        const canvas = rendererRef.current?.domElement;
        if (!canvas) return;

        const onFloorClick = (e) => {
            if (fpsMode) return;
            const anyActive =
                clickMode !== "none" || visClickMode ||
                exitClickMode || stairMode || fireClickMode;
            if (!anyActive) return;
            if (!sceneRef.current || !cameraRef.current) return;

            const rect  = canvas.getBoundingClientRect();
            const mouse = new THREE.Vector2(
                 ((e.clientX - rect.left) / rect.width)  * 2 - 1,
                -((e.clientY - rect.top)  / rect.height) * 2 + 1
            );
            clickRayRef.current.setFromCamera(mouse, cameraRef.current);

            const mgr        = floorMgrRef.current;
            const floorPlane = mgr?.getFloorPlane(activeFloor);
            if (!floorPlane) return;

            const hits = clickRayRef.current.intersectObject(floorPlane);
            if (!hits.length) return;

            const point  = hits[0].point.clone();
            const grid   = mgr.getGrid(activeFloor);
            const floorY = getFloorY(activeFloor);

            if (clickMode === "start") {
                startPosRef.current = point.clone();
                placeStartMarker(sceneRef.current, point);
                setStartSet(true);
                setClickMode("end");
                setStatus("✓ Start set — click floor for end");

            } else if (clickMode === "end") {
                endPosRef.current = point.clone();
                placeEndMarker(sceneRef.current, point);
                setEndSet(true);
                setClickMode("none");
                setStatus("✓ End set — click Find Path");

            } else if (visClickMode) {
                placeObserverMarker(sceneRef.current, point);
                setObserverSet(true);
                setVisClickMode(false);
                if (grid) {
                    computeVisibility(sceneRef.current, point, grid);
                    setShowVis(true);
                    renderVisibilityOverlay(sceneRef.current, grid, floorY);
                    if (showHeatmap) {
                        computeHeatmap(grid, exitCellRef.current, { wBlind, wDist, wCorner });
                        renderHeatmap(sceneRef.current, grid, floorY);
                    }
                    setStatus("✓ Visibility computed");
                }

            } else if (exitClickMode) {
                if (!grid) return;
                const { minX, minZ, cellSize, cols, rows, grid: g } = grid;
                const col = Math.floor((point.x - minX) / cellSize);
                const row = Math.floor((point.z - minZ) / cellSize);
                if (col >= 0 && col < cols && row >= 0 && row < rows && g[row][col].walkable) {
                    exitCellRef.current = [{ col, row }];
                    setExitSet(true);
                    setExitClickMode(false);
                    _placeExitMarker(sceneRef.current, point);
                    setStatus("✓ Exit set");
                }

            } else if (stairMode) {
                if (!grid) return;
                const { minX, minZ, cellSize, cols, rows } = grid;
                const col = Math.floor((point.x - minX) / cellSize);
                const row = Math.floor((point.z - minZ) / cellSize);
                if (col >= 0 && col < cols && row >= 0 && row < rows) {
                    mgr.markStair(activeFloor, col, row);
                    setStatus(`✓ Stair marked on floor ${activeFloor} at [${col},${row}]`);
                }

            } else if (fireClickMode) {
                if (!grid) return;
                const { minX, minZ, cellSize, cols, rows, grid: g } = grid;
                const col = Math.floor((point.x - minX) / cellSize);
                const row = Math.floor((point.z - minZ) / cellSize);
                if (col >= 0 && col < cols && row >= 0 && row < rows && g[row][col].walkable) {
                    placeFireMarker(sceneRef.current, point, floorY);
                    setFireClickMode(false);

                    startFire(sceneRef.current, grid, col, row, () => {
                        if (showHeatmap && grid && sceneRef.current) {
                            computeHeatmap(grid, exitCellRef.current, { wBlind, wDist, wCorner });
                            renderHeatmap(sceneRef.current, grid, floorY);
                        }
                    });

                    setFireRunning(true);
                    setStatus("🔥 Fire spreading — heatmap updating live");
                }
            }
        };

        canvas.addEventListener("click", onFloorClick);
        return () => canvas.removeEventListener("click", onFloorClick);
    }, [
        clickMode, fpsMode, visClickMode, exitClickMode,
        stairMode, fireClickMode, activeFloor,
        showHeatmap, wBlind, wDist, wCorner
    ]);

    // ── Actions ───────────────────────────────────────────────
    const runPathfinding = () => {
        const grid = floorMgrRef.current?.getGrid(activeFloor);
        if (!startPosRef.current || !endPosRef.current || !grid) return;
        const raw = findPath(grid, startPosRef.current, endPosRef.current);
        if (!raw?.length) {
            setPathFound(false);
            setStatus("✗ No path found");
            return;
        }
        drawPath(sceneRef.current, pathToWorld(raw, grid, getFloorY(activeFloor)));
        setPathFound(true);
        setStatus(`✓ Path found — ${raw.length} steps`);
    };

    const resetPath = () => {
        clearPath(sceneRef.current);
        startPosRef.current = null; endPosRef.current = null;
        setStartSet(false); setEndSet(false);
        setPathFound(null); setClickMode("none");
    };

    const resetVisibility = () => {
        removeVisibilityOverlay(sceneRef.current);
        removeObserverMarker(sceneRef.current);
        setShowVis(false); setObserverSet(false); setVisClickMode(false);
    };

    const toggleHeatmap = () => {
        const grid = floorMgrRef.current?.getGrid(activeFloor);
        if (showHeatmap) {
            removeHeatmap(sceneRef.current);
            setShowHeatmap(false);
        } else {
            if (!grid) return;
            computeHeatmap(grid, exitCellRef.current, { wBlind, wDist, wCorner });
            renderHeatmap(sceneRef.current, grid, getFloorY(activeFloor));
            setShowHeatmap(true);
        }
    };

    const handleStopFire = () => {
        const grid = floorMgrRef.current?.getGrid(activeFloor);
        stopFire(sceneRef.current, grid);
        removeFireMarker(sceneRef.current);
        setFireRunning(false);
        setStatus("Fire stopped");
        if (showHeatmap && grid) {
            computeHeatmap(grid, exitCellRef.current, { wBlind, wDist, wCorner });
            renderHeatmap(sceneRef.current, grid, getFloorY(activeFloor));
        }
    };

    const handleStartAgents = () => {
        const grid = floorMgrRef.current?.getGrid(activeFloor);
        if (!grid || !exitCellRef.current?.length) {
            setStatus("✗ Set an exit point first");
            return;
        }
        startAgents(sceneRef.current, grid, exitCellRef.current[0], agentCount);
        setAgentsRunning(true);
        setStatus(`✓ ${agentCount} agents moving toward exit`);
    };

    const handleStopAgents = () => {
        stopAgents(sceneRef.current);
        setAgentsRunning(false);
        setStatus("Agents stopped");
    };

    const getHint = () => {
        if (clickMode === "start")  return "👆 Click floor — START point";
        if (clickMode === "end")    return "👆 Click floor — END point";
        if (visClickMode)           return "👆 Click floor — observer";
        if (exitClickMode)          return "👆 Click floor — exit point";
        if (stairMode)              return "👆 Click floor — stair connector";
        if (fireClickMode)          return "👆 Click floor — fire origin";
        return null;
    };

    const hint         = getHint();
    const activeUpload = floorUploads[activeFloor];

    return (
        <div className="app-layout">
            <div className="sidebar">

                <div style={{ borderBottom:"1px solid #30363d", paddingBottom:12 }}>
                    <h1 style={{ fontSize:15, fontWeight:700, color:"#58a6ff", marginBottom:4 }}>
                        Tactical System
                    </h1>
                    <p style={{
                        fontSize:11,
                        color: status.includes("✗") || status.includes("offline")
                            ? "#ff6b6b" : "#5dbe6a"
                    }}>
                        {status}
                    </p>
                </div>

                {fpsMode ? (
                    <div style={{ background:"#1a4a1a", border:"1px solid #2ea043",
                        borderRadius:6, padding:"8px 12px", fontSize:12, color:"#5dbe6a" }}>
                        FPS MODE — Floor {activeFloor}
                        <span style={{ color:"#6e7681", fontSize:11, display:"block", marginTop:2 }}>
                            WASD · Mouse · ESC exit
                        </span>
                    </div>
                ) : floorCount > 0 ? (
                    <div style={{ background:"#1a1a3a", border:"1px solid #30363d",
                        borderRadius:6, padding:"8px 12px", fontSize:11, color:"#6e7681" }}>
                        Click viewport → FPS · Drag → orbit · Scroll → zoom
                    </div>
                ) : null}

                {hint && !fpsMode && (
                    <div style={{ background:"#2c2a1a", border:"1px solid #f0a500",
                        borderRadius:6, padding:"8px 12px", fontSize:12, color:"#f0a500" }}>
                        {hint}
                    </div>
                )}

                {/* Multi-Floor */}
                <Section title="Multi-Floor Blueprint">
                    <p className="hint-text" style={{ marginBottom:8 }}>
                        Upload one blueprint per floor.
                    </p>
                    {Array.from({ length: MAX_FLOORS }, (_, i) => (
                        <div key={i} style={{ marginBottom:8 }}>
                            <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:4 }}>
                                <div style={{ width:8, height:8, borderRadius:"50%",
                                    background: floorUploads[i] ? "#5dbe6a" : "#30363d", flexShrink:0 }}/>
                                <span style={{ fontSize:12, color: floorUploads[i] ? "#c9d1d9" : "#6e7681" }}>
                                    Floor {i}{floorUploads[i] ? ` — ${floorUploads[i].count} walls` : " — not uploaded"}
                                </span>
                            </div>
                            <label style={{ display:"block", padding:"6px 10px",
                                background: activeFloor===i && floorUploads[i] ? "#1f3a8c" : "#21262d",
                                border: activeFloor===i ? "1px solid #58a6ff" : "1px solid #30363d",
                                borderRadius:6, fontSize:12, color:"#c9d1d9",
                                cursor:"pointer", textAlign:"center" }}>
                                {floorUploads[i] ? `Re-upload Floor ${i}` : `Upload Floor ${i}`}
                                <input type="file" accept="image/*" style={{ display:"none" }}
                                    onChange={e => { const f=e.target.files[0]; if(f) handleFloorUpload(i,f); e.target.value=""; }}/>
                            </label>
                        </div>
                    ))}

                    {floorCount > 1 && (
                        <div style={{ marginTop:8 }}>
                            <p style={{ fontSize:10, color:"#6e7681", marginBottom:6,
                                textTransform:"uppercase", letterSpacing:1 }}>Active Floor</p>
                            <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
                                {floorMgrRef.current?.getFloorIndices().map(idx => (
                                    <button key={idx} onClick={() => switchToFloor(idx)}
                                        style={{ padding:"5px 10px", fontSize:12,
                                            background: activeFloor===idx ? "#1f3a8c" : "#21262d",
                                            color:"#fff",
                                            border: activeFloor===idx ? "1px solid #58a6ff" : "none",
                                            borderRadius:4, cursor:"pointer" }}>
                                        F{idx}
                                    </button>
                                ))}
                            </div>
                            <button onClick={toggleViewMode} style={{ width:"100%", marginTop:8,
                                padding:"6px", fontSize:11,
                                background: viewMode==="single" ? "#1f3a8c" : "#21262d",
                                color:"#fff", border:"none", borderRadius:4, cursor:"pointer" }}>
                                {viewMode==="single" ? "View: Single Floor" : "View: All Stacked"}
                            </button>
                        </div>
                    )}

                    {floorCount > 0 && (
                        <div style={{ marginTop:8 }}>
                            <Btn onClick={() => setStairMode(v => !v)}
                                active={stairMode} color="#4a3a00">
                                {stairMode ? "Cancel Stair Mode" : "Mark Stair/Connector"}
                            </Btn>
                        </div>
                    )}
                </Section>

                {/* Parameters */}
                {floorCount > 0 && (
                    <Section title="Parameters">
                        <Slider label="Wall Height" value={wallH}
                            min={1} max={8} step={0.5} onChange={setWallH}/>
                        <Slider label="Scale" value={scale}
                            min={0.01} max={0.2} step={0.005} onChange={setScale}/>
                    </Section>
                )}

                {/* Fire */}
                {activeUpload && (
                    <Section title="🔥 Fire Simulation">
                        {!fireRunning ? (
                            <Btn onClick={() => setFireClickMode(v => !v)}
                                active={fireClickMode} color="#6e2a00">
                                {fireClickMode ? "Cancel" : "Set Fire Origin"}
                            </Btn>
                        ) : (
                            <Btn onClick={handleStopFire} color="#8b2222">
                                Stop Fire
                            </Btn>
                        )}
                        {fireRunning && (
                            <div style={{ background:"#1a0800", border:"1px solid #ff4400",
                                borderRadius:6, padding:"8px 10px", fontSize:11, color:"#ff8844", marginTop:4 }}>
                                🔥 Fire spreading
                                <br/>
                                <span style={{ color:"#6e7681", fontSize:10 }}>
                                    Yellow→red. Heatmap updates live. Agents reroute.
                                </span>
                            </div>
                        )}
                        <p className="hint-text" style={{ marginTop:6 }}>
                            Click "Set Fire Origin" then click the floor.
                        </p>
                    </Section>
                )}

                {/* Agents */}
                {activeUpload && exitSet && (
                    <Section title="👥 Multi-Agent Simulation">
                        <Slider label={`Agents: ${agentCount}`}
                            value={agentCount} min={1} max={10} step={1}
                            onChange={setAgentCount}/>
                        {!agentsRunning ? (
                            <Btn onClick={handleStartAgents} color="#1c456e">
                                Start Agents
                            </Btn>
                        ) : (
                            <Btn onClick={handleStopAgents} color="#6e1c1c">
                                Stop Agents
                            </Btn>
                        )}
                        {agentsRunning && (
                            <div style={{ background:"#0d1a2a", border:"1px solid #00ccff",
                                borderRadius:6, padding:"8px 10px", fontSize:11, color:"#00ccff", marginTop:4 }}>
                                {agentCount} agents active
                                <br/>
                                <span style={{ color:"#6e7681", fontSize:10 }}>
                                    Coloured spheres move to exit.
                                    Slow in crowds. Reroute around fire.
                                    Turn white on exit.
                                </span>
                            </div>
                        )}
                        <p className="hint-text" style={{ marginTop:6 }}>
                            Requires exit point. Agents spawn randomly
                            and navigate using A*.
                        </p>
                    </Section>
                )}

                {/* Heatmap */}
                {activeUpload && (
                    <Section title={`Heatmap — Floor ${activeFloor}`}>
                        <Btn onClick={() => setExitClickMode(v => !v)}
                            active={exitClickMode} color="#4a2c7a"
                            style={{ border: exitSet ? "1px solid #8b4fff" : "none" }}>
                            {exitSet ? "✓ Exit set" : "1. Set Exit Point"}
                        </Btn>
                        <Btn onClick={toggleHeatmap} active={showHeatmap}
                            color={showHeatmap ? "#6e1c1c" : "#1c6e3a"}>
                            {showHeatmap ? "Hide Heatmap" : "2. Show Heatmap"}
                        </Btn>
                        {showHeatmap && (
                            <>
                                <Slider label="Blind Spot" value={wBlind}
                                    min={0} max={10} step={1} onChange={setWBlind}/>
                                <Slider label="Distance"   value={wDist}
                                    min={0} max={10} step={1} onChange={setWDist}/>
                                <Slider label="Corner"     value={wCorner}
                                    min={0} max={10} step={1} onChange={setWCorner}/>
                                <Legend items={[
                                    {color:"#27ae60",label:"Safe"},
                                    {color:"#f1c40f",label:"Caution"},
                                    {color:"#c0392b",label:"Critical"}
                                ]}/>
                            </>
                        )}
                    </Section>
                )}

                {/* Visibility */}
                {activeUpload && (
                    <Section title={`Visibility — Floor ${activeFloor}`}>
                        <Btn onClick={() => setVisClickMode(v => !v)}
                            active={visClickMode} color="#6e4c1c">
                            {visClickMode ? "Cancel"
                                : observerSet ? "Move Observer"
                                : "Place Observer"}
                        </Btn>
                        {observerSet && (
                            <Btn onClick={resetVisibility} color="#21262d">
                                Clear Visibility
                            </Btn>
                        )}
                        {showVis && (
                            <Legend items={[
                                {color:"#00aa55",label:"Visible"},
                                {color:"#cc2222",label:"Blind spot"}
                            ]}/>
                        )}
                    </Section>
                )}

                {/* Pathfinding */}
                {activeUpload && (
                    <Section title={`Pathfinding — Floor ${activeFloor}`}>
                        <Btn onClick={() => setClickMode(clickMode==="start"?"none":"start")}
                            active={clickMode==="start"} color="#1c6e3a"
                            style={{ border: startSet ? "1px solid #2ea043" : "none" }}>
                            {startSet ? "✓ Start set" : "1. Set Start"}
                        </Btn>
                        <Btn onClick={() => setClickMode(clickMode==="end"?"none":"end")}
                            active={clickMode==="end"} color="#6e1c1c"
                            style={{ border: endSet ? "1px solid #ff4444" : "none" }}>
                            {endSet ? "✓ End set" : "2. Set End"}
                        </Btn>
                        <Btn onClick={runPathfinding}
                            disabled={!startSet||!endSet} color="#1c6e3a">
                            3. Find Path
                        </Btn>
                        <Btn onClick={resetPath} color="#21262d">Reset Path</Btn>
                        {pathFound === true && (
                            <p style={{ fontSize:12, color:"#5dbe6a", marginBottom:4 }}>
                                ✓ Route visible on floor
                            </p>
                        )}
                        {pathFound === false && (
                            <p style={{ fontSize:12, color:"#ff6b6b", marginBottom:4 }}>
                                ✗ No path found
                            </p>
                        )}
                    </Section>
                )}

                {/* Debug */}
                {activeUpload && (
                    <Section title="Debug">
                        <Toggle label="Show wall grid" value={showGrid} onChange={setShowGrid}/>
                    </Section>
                )}

                {/* QR Sync */}
                {floorCount > 0 && (
                    <Section title="QR Sync">
                        <QRSync
                            floors={
                                floorMgrRef.current?.getFloorIndices()
                                    .map(i => ({
                                        floorIndex: i,
                                        walls:      floorMgrRef.current.getWalls(i),
                                        stairs:     floorMgrRef.current.floors[i]?.stairs || []
                                    })) || []
                            }
                            scale={scale} wallHeight={wallH}
                            exitCells={exitCellRef.current}
                            weights={{ wBlind, wDist, wCorner }}
                        />
                    </Section>
                )}

                {/* Correction Tools */}
                {activeUpload && (
                    <CorrectionTools
                        scene={sceneRef.current}
                        wallData={
                            floorUploads[activeFloor]
                                ? { walls: floorUploads[activeFloor].walls,
                                    count: floorUploads[activeFloor].count }
                                : null
                        }
                        onWallDataChange={data => {
                            setFloorUploads(prev => ({
                                ...prev,
                                [activeFloor]: {
                                    ...prev[activeFloor],
                                    walls: data.walls, count: data.count
                                }
                            }));
                        }}
                    />
                )}

            </div>

            <div className="viewport" ref={mountRef} />
        </div>
    );
}

function _placeExitMarker(scene, position) {
    _clearExitMarker(scene);
    const geo  = new THREE.CylinderGeometry(0.2, 0.2, 1.5, 8);
    const mat  = new THREE.MeshLambertMaterial({ color: 0x4488ff });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(position.x, position.y + 0.75, position.z);
    mesh.name = "exit-marker";
    scene.add(mesh);
    const rGeo = new THREE.RingGeometry(0.3, 0.5, 16);
    const rMat = new THREE.MeshBasicMaterial({
        color:0x4488ff, transparent:true, opacity:0.7, side:THREE.DoubleSide
    });
    const ring = new THREE.Mesh(rGeo, rMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(position.x, position.y + 0.05, position.z);
    ring.name = "exit-ring";
    scene.add(ring);
}

function _clearExitMarker(scene) {
    if (!scene) return;
    ["exit-marker","exit-ring"].forEach(name => {
        const o = scene.getObjectByName(name);
        if (o) { o.geometry?.dispose(); o.material?.dispose(); scene.remove(o); }
    });
}

export default App;