// Отрисовка плиток ПЭС с группировкой по филиалам и ПО.
import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Tooltip } from "antd";
import { formatPowerKw, STATUS_META } from "../js/pesModuleMeta";
import { buildGroupedPes, normalizeBranchName } from "../js/pesTilesBoard.utils";
import usePesMapFocusStore from "../../../stores/pes/usePesMapFocusStore";
import PesTileTooltip from "./PesTileTooltip";

function PesTile({ item, selected, onToggle, selectable }) {
  const status = item?.effectiveStatus || "ready";
  const meta = STATUS_META[status] || STATUS_META.ready;
  const isPriority = Boolean(item?.prioritet);
  const isReserve = Boolean(item?.rezerv);
  const focusedItem = usePesMapFocusStore((s) => s.focusedItem);
  const toggleFocus = usePesMapFocusStore((s) => s.toggleFocus);
  const isMapFocused =
    Boolean(focusedItem) && String(focusedItem?.id) === String(item?.id);

  const className = [
    "pes-tile",
    `pes-tile--${status}`,
    isPriority ? "pes-tile--priority" : "",
    isReserve ? "pes-tile--reserve" : "",
    selected ? "pes-tile--selected" : "",
    isMapFocused ? "pes-tile--map-focus" : "",
    selectable ? "" : "pes-tile--disabled",
  ]
    .filter(Boolean)
    .join(" ");

  // Клик по плитке фокусирует её на карте; повторный клик снимает фокус.
  const activate = () => toggleFocus(item);

  return (
    <Tooltip
      title={<PesTileTooltip item={item} meta={meta} />}
      overlayClassName="pes-tile-tooltip-overlay"
      placement="top"
      mouseEnterDelay={0.1}
    >
      <div
        className={className}
        role={selectable ? "button" : "group"}
        tabIndex={selectable ? 0 : -1}
        onClick={() => {
          activate();
          if (!selectable) return;
          onToggle(item.id);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            activate();
            if (selectable) onToggle(item.id);
          }
        }}
      >
        <div className="pes-tile__top">
          <span className="pes-tile__number">№{item.number}</span>
          <span className="pes-tile__power">{formatPowerKw(item.powerKw)}</span>
        </div>
      </div>
    </Tooltip>
  );
}

// Одиночные ПО (1 плитка) идут парами в одну строку — экономим высоту колонки.
function buildPoRows(pos) {
  const rows = [];
  pos.forEach((p) => {
    const solo = p.items.length === 1;
    const last = rows[rows.length - 1];
    if (solo && last?.solo && last.pois.length < 2) {
      last.pois.push(p);
      return;
    }
    rows.push({ solo, pois: [p] });
  });
  return rows;
}

function BranchCard({ branch, selected, onToggle, selectable }) {
  return (
    <div className="pes-branch">
      <div className="pes-branch__title">
        {branch.branch} <span className="pes-branch__count">({branch.count})</span>
      </div>
      {buildPoRows(branch.pos).map((row, rowIndex) => (
        <div
          key={`${branch.branch}__row__${rowIndex}`}
          className={row.pois.length > 1 ? "pes-po-row pes-po-row--pair" : "pes-po-row"}
        >
          {row.pois.map((p) => (
            <div key={`${branch.branch}__${p.po}`} className="pes-po">
              <div className="pes-po__title">{p.po}</div>
              <div className="pes-tiles">
                {p.items.map((it) => (
                  <PesTile
                    key={it.id}
                    item={it}
                    selected={selected.includes(it.id)}
                    onToggle={onToggle}
                    selectable={selectable}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function PesTilesBoard({
  items,
  selected,
  onToggle,
  selectable,
  className = "",
  branchGroups = null,
  showGroupTitles = true,
}) {
  const boardRef = useRef(null);
  const grouped = useMemo(() => buildGroupedPes(items), [items]);
  const groupedByBranch = useMemo(() => {
    const map = new Map();
    grouped.forEach((branch) => {
      map.set(normalizeBranchName(branch.branch), branch);
    });
    return map;
  }, [grouped]);

  // Dense columns spread evenly, sparse (filtered) ones stay top-aligned.
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return undefined;

    const sync = () => {
      const groups = board.querySelectorAll(".pes-board-group");
      groups.forEach((group) => {
        const content = [...group.children].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0);
        const room = group.getBoundingClientRect().height;
        group.classList.toggle("pes-board-group--spread", room > 0 && content >= room * 0.72);
      });
    };

    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(board);
    return () => observer.disconnect();
  }, [items]);

  if (Array.isArray(branchGroups) && branchGroups.length) {
    const used = new Set();
    const groups = branchGroups
      .map((group) => {
        const branches = (group.branches || [])
          .map((branchName) => {
            const key = normalizeBranchName(branchName);
            const branch = groupedByBranch.get(key);
            if (branch) used.add(key);
            return branch;
          })
          .filter(Boolean);
        return { ...group, branches };
      })
      .filter((group) => group.branches.length);

    const leftovers = grouped.filter((branch) => !used.has(normalizeBranchName(branch.branch)));
    if (leftovers.length) {
      groups.push({ title: "Прочее", branches: leftovers });
    }

    return (
      <div
        ref={boardRef}
        className={["pes-board", "pes-board--grouped", className].filter(Boolean).join(" ")}
      >
        {groups.map((group) => (
          <section
            key={group.title}
            className={["pes-board-group", group.mod].filter(Boolean).join(" ")}
          >
            {showGroupTitles && <div className="pes-board-group__title">{group.title}</div>}
            {group.branches.map((branch) => (
              <BranchCard
                key={branch.branch}
                branch={branch}
                selected={selected}
                onToggle={onToggle}
                selectable={selectable}
              />
            ))}
          </section>
        ))}
      </div>
    );
  }

  return (
    <div ref={boardRef} className={["pes-board", className].filter(Boolean).join(" ")}>
      {grouped.map((b) => (
        <BranchCard
          key={b.branch}
          branch={b}
          selected={selected}
          onToggle={onToggle}
          selectable={selectable}
        />
      ))}
    </div>
  );
}
