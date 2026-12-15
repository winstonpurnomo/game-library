import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { Link } from "@tanstack/react-router";
import { BotIcon, LockIcon, MinusIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { CardBack } from "@/components/ui/playing-card";
import type { GameRoom, RoomSearch, SetupStep } from "@/lib/game-room";

type SetupProps = {
  title: ReactNode;
  search: RoomSearch;
  updateSearch: (patch: Partial<RoomSearch>) => void;
  goToStep: (step: SetupStep) => void;
};

export function teamLetter(seatIndex: number) {
  return seatIndex % 2 === 0 ? "A" : "B";
}

export function NameStep({ title, search, updateSearch, goToStep }: SetupProps) {
  const joiningShared =
    search.autoJoin && search.mode === "join" && search.room.trim() !== "";
  const next = () => goToStep(joiningShared ? "game" : "room");

  return (
    <div className="mx-auto grid max-w-md gap-6 px-4 pt-10">
      {title}
      <section className="paper relative grid gap-5 rounded-md px-6 pt-7 pb-6">
        <span className="rivet absolute top-2 left-2" />
        <span className="rivet absolute top-2 right-2" />
        <div className="text-center">
          <h2 className="text-2xl font-black">Take a seat</h2>
          <p className="text-sm text-[#7a6248] italic">
            What should the table call you?
          </p>
        </div>

        <label className="grid gap-1.5">
          <span className="text-xs font-extrabold tracking-[0.18em] text-[#7a6248] uppercase">
            Your name
          </span>
          <input
            value={search.name}
            autoFocus
            onChange={(event) => updateSearch({ name: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter" && search.name.trim() !== "") {
                next();
              }
            }}
            placeholder="e.g. Grandma June"
            className="well h-12 rounded-md px-3 font-[Fraunces] text-xl outline-none"
          />
        </label>

        {joiningShared ? (
          <p className="rounded-sm border border-dashed border-[#b9a072] px-3 py-2 text-center text-sm">
            You've been invited to{" "}
            <span className="font-[Fraunces] font-black">{search.room}</span>
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <Link to="/">
            <Button variant="outline">Leave</Button>
          </Link>
          <Button size="lg" disabled={search.name.trim() === ""} onClick={next}>
            {joiningShared ? "Sit down" : "Continue"}
          </Button>
        </div>
      </section>
    </div>
  );
}

export function RoomStep({
  title,
  search,
  updateSearch,
  goToStep,
  room,
}: SetupProps & {
  room: Pick<
    GameRoom,
    | "rooms"
    | "roomListError"
    | "creatorRoomTokens"
    | "createRoomNameTaken"
    | "refreshRooms"
    | "deleteRoom"
  >;
}) {
  const roomTabIsCreate = search.mode === "create";

  return (
    <div className="mx-auto grid max-w-2xl gap-6 px-4 pt-10">
      {title}
      <section className="paper relative grid gap-5 rounded-md px-5 pt-6 pb-6 sm:px-7">
        <span className="rivet absolute top-2 left-2" />
        <span className="rivet absolute top-2 right-2" />

        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black">Find a table</h2>
            <p className="text-sm text-[#7a6248] italic">
              Playing as <span className="font-bold not-italic">{search.name}</span>
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => goToStep("name")}>
            Rename
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-md bg-[#2b1a0e]/10 p-1.5 shadow-[inset_0_2px_4px_rgb(60_40_10/0.25)]">
          <Button
            variant="outline"
            data-pressed={roomTabIsCreate ? "" : undefined}
            onClick={() => updateSearch({ mode: "create" })}
          >
            Set up a new table
          </Button>
          <Button
            variant="outline"
            data-pressed={roomTabIsCreate ? undefined : ""}
            onClick={() => updateSearch({ mode: "join" })}
          >
            Join a table
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="text-xs font-extrabold tracking-[0.18em] text-[#7a6248] uppercase">
              Table name
            </span>
            <input
              value={search.room}
              onChange={(event) => updateSearch({ room: event.target.value })}
              placeholder="the-back-porch"
              className="well h-11 rounded-md px-3 font-[Fraunces] text-lg outline-none"
            />
          </label>
          <label className="grid gap-1.5">
            <span className="text-xs font-extrabold tracking-[0.18em] text-[#7a6248] uppercase">
              Password <span className="normal-case italic">(optional)</span>
            </span>
            <input
              value={search.password}
              onChange={(event) => updateSearch({ password: event.target.value })}
              placeholder="••••"
              className="well h-11 rounded-md px-3 text-lg outline-none"
            />
          </label>
        </div>

        {roomTabIsCreate ? (
          <div className="grid gap-1 text-sm">
            <p className="text-[#7a6248] italic">
              You'll get a lobby where you can seat players, add bots and pick
              teams.
            </p>
            {room.createRoomNameTaken ? (
              <p className="font-bold text-[#a3261c]">
                That table name is taken. Pick another.
              </p>
            ) : null}
          </div>
        ) : (
          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#b9a072] pb-2">
              <h3 className="text-lg font-black">Open tables</h3>
              <Button size="xs" variant="ghost" onClick={() => room.refreshRooms()}>
                <RefreshCwIcon />
                Refresh
              </Button>
            </div>

            {room.rooms.length > 0 ? (
              <ul className="grid">
                {room.rooms.map((listed) => {
                  const selected = listed.name === search.room;
                  return (
                    <li
                      key={listed.name}
                      className={[
                        "flex items-center gap-3 border-b border-dashed border-[#d6c39b] px-2 py-2.5 last:border-b-0",
                        selected ? "bg-[#f6dc8e]/30" : "",
                      ].join(" ")}
                    >
                      <div
                        className="flex gap-1"
                        aria-label={`${listed.players} of ${listed.maxPlayers} seats taken`}
                      >
                        {Array.from({ length: listed.maxPlayers }, (_, index) => (
                          <span
                            key={index}
                            className={[
                              "size-2.5 rounded-full",
                              index < listed.players
                                ? "bg-[#7d1d1b] shadow-[0_1px_0_#3e0b0a]"
                                : "bg-[#2b1a0e]/10 shadow-[inset_0_1px_2px_rgb(0_0_0/0.3)]",
                            ].join(" ")}
                          />
                        ))}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate font-[Fraunces] text-lg leading-tight font-black">
                          {listed.name}
                          {listed.hasPassword ? (
                            <LockIcon
                              className="size-3.5 text-[#7a6248]"
                              aria-label="Password protected"
                            />
                          ) : null}
                        </p>
                        <p className="text-xs text-[#7a6248]">
                          {listed.status === "playing" ? "Cards are out" : "Waiting in lobby"}
                          {listed.targetScore ? ` · to ${listed.targetScore}` : ""}
                          {listed.botCount > 0
                            ? ` · ${listed.botCount} bot${listed.botCount === 1 ? "" : "s"} (${listed.botDifficulty})`
                            : ""}
                        </p>
                      </div>
                      {room.creatorRoomTokens[listed.name] ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-[#a3261c]"
                          onClick={() => room.deleteRoom(listed.name)}
                        >
                          Close
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        onClick={() => updateSearch({ mode: "join", room: listed.name })}
                      >
                        {selected ? "Selected" : "Pick"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-4 text-center text-sm text-[#7a6248] italic">
                No tables are open. Set one up and invite the others.
              </p>
            )}
            {room.roomListError ? (
              <p className="text-sm font-bold text-[#a3261c]">{room.roomListError}</p>
            ) : null}
          </section>
        )}

        <div className="flex justify-end">
          <Button
            size="lg"
            disabled={
              search.room.trim() === "" ||
              (roomTabIsCreate && room.createRoomNameTaken)
            }
            onClick={() => goToStep("game")}
          >
            {roomTabIsCreate ? "Open the table" : "Sit down"}
          </Button>
        </div>
      </section>
    </div>
  );
}

export function ConnectingScreen({
  title,
  statusText,
  onOtherTables,
  onRetry,
}: {
  title: ReactNode;
  statusText: string;
  onOtherTables: () => void;
  onRetry: () => void;
}) {
  return (
    <div className="mx-auto grid max-w-md gap-6 px-4 pt-16">
      {title}
      <section className="paper grid justify-items-center gap-4 rounded-md px-6 py-8 text-center">
        <div className="relative h-24 w-20 text-[12px]">
          {[0, 1, 2].map((index) => (
            <CardBack
              key={index}
              size="fluid"
              className="absolute top-0 left-0 animate-bounce"
              style={{
                animationDelay: `${index * 140}ms`,
                transform: `rotate(${(index - 1) * 8}deg)`,
              }}
            />
          ))}
        </div>
        <p className="font-[Fraunces] text-xl font-black">Pulling up a chair…</p>
        <p className="text-sm text-[#7a6248] italic">{statusText}</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onOtherTables}>
            Other tables
          </Button>
          <Button onClick={onRetry}>Try again</Button>
        </div>
      </section>
    </div>
  );
}

export type LobbyPlayer = {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  isBot: boolean;
};

function LobbyTentCardBody({ player }: { player: LobbyPlayer }) {
  return (
    <>
      <p className="truncate font-[Fraunces] text-base leading-tight font-black">
        {player.name}
      </p>
      <p className="text-[11px] font-bold tracking-wider text-[#7a6248] uppercase">
        {player.isBot ? "Bot" : player.connected ? "Seated" : "Away"}
      </p>
    </>
  );
}

function LobbyPlayerDraggable({ player }: { player: LobbyPlayer }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: `player:${player.id}` });
  const style = transform
    ? {
        transform: `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`,
      }
    : undefined;

  return (
    <button
      ref={setNodeRef}
      type="button"
      style={style}
      className={[
        "paper w-full cursor-grab rounded-sm px-3 py-2 text-left active:cursor-grabbing",
        isDragging ? "opacity-40" : "",
      ].join(" ")}
      {...listeners}
      {...attributes}
    >
      <LobbyTentCardBody player={player} />
    </button>
  );
}

function LobbySeatDropZone({
  seatIndex,
  player,
  draggable,
}: {
  seatIndex: number;
  player: LobbyPlayer | null;
  draggable: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `seat:${seatIndex}`,
    disabled: !draggable,
  });

  return (
    <div
      ref={setNodeRef}
      className={[
        "grid gap-1.5 rounded-lg p-1.5 transition-[background-color,box-shadow]",
        isOver ? "bg-[#f6dc8e]/25 shadow-[0_0_0_2px_#f6dc8e]" : "",
      ].join(" ")}
    >
      <p className="text-center text-[10px] font-extrabold tracking-[0.2em] text-[#f6dc8e]/80 uppercase">
        Seat {seatIndex + 1} · Team {teamLetter(seatIndex)}
      </p>
      {player ? (
        draggable ? (
          <LobbyPlayerDraggable player={player} />
        ) : (
          <div className="paper rounded-sm px-3 py-2">
            <LobbyTentCardBody player={player} />
          </div>
        )
      ) : (
        <div className="grid h-[3.4rem] place-items-center rounded-sm border-2 border-dashed border-[#f6dc8e]/35 text-sm text-[#f4dcae]/60 italic">
          Empty chair
        </div>
      )}
    </div>
  );
}

function parseDraggedPlayerId(activeId: string) {
  return activeId.startsWith("player:") ? activeId.slice("player:".length) : null;
}

function parseDropSeatId(overId: string) {
  if (!overId.startsWith("seat:")) {
    return null;
  }
  const seat = Number(overId.slice("seat:".length));
  return Number.isInteger(seat) && seat >= 0 && seat <= 3 ? seat : null;
}

/** Felt with four chairs; the host drags name cards between them to pick partners. */
export function LobbySeats({
  players,
  canArrange,
  onMove,
}: {
  players: LobbyPlayer[];
  canArrange: boolean;
  onMove: (playerId: string, seatIndex: number) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );
  const bySeat = new Map(players.map((player) => [player.seatIndex, player]));
  const dragged = dragId ? players.find((player) => player.id === dragId) : null;

  const handleDragEnd = (event: DragEndEvent) => {
    setDragId(null);
    const playerId = parseDraggedPlayerId(String(event.active.id));
    const seat = event.over ? parseDropSeatId(String(event.over.id)) : null;
    const player = players.find((item) => item.id === playerId);
    if (player && seat !== null && player.seatIndex !== seat) {
      onMove(player.id, seat);
    }
  };

  return (
    <div className="table-rail">
      <div className="felt relative rounded-[1.4rem] px-3 py-5 sm:px-6 sm:py-7">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={(event) => setDragId(parseDraggedPlayerId(String(event.active.id)))}
          onDragCancel={() => setDragId(null)}
          onDragEnd={handleDragEnd}
        >
          <div className="mx-auto grid w-full max-w-xl grid-cols-3 grid-rows-3 items-center gap-2 sm:gap-4">
            {(
              [
                [2, "col-start-2 row-start-1"],
                [1, "col-start-1 row-start-2"],
                [3, "col-start-3 row-start-2"],
                [0, "col-start-2 row-start-3"],
              ] as const
            ).map(([seatIndex, cell]) => (
              <div key={seatIndex} className={cell}>
                <LobbySeatDropZone
                  seatIndex={seatIndex}
                  player={bySeat.get(seatIndex) ?? null}
                  draggable={canArrange}
                />
              </div>
            ))}
            <div className="col-start-2 row-start-2 grid place-items-center">
              <div className="relative h-24 w-20 text-[11px] sm:text-[13px]">
                {[0, 1, 2, 3].map((index) => (
                  <CardBack
                    key={index}
                    size="fluid"
                    className="absolute top-0 left-0"
                    style={{
                      transform: `translate(${index * 0.06}em, ${-index * 0.12}em) rotate(${index % 2 ? 2 : -1}deg)`,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
          <DragOverlay>
            {dragged ? (
              <div className="paper w-40 rotate-3 rounded-sm px-3 py-2 shadow-2xl">
                <LobbyTentCardBody player={dragged} />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>
    </div>
  );
}

/** Add/remove bot buttons plus the easy/medium/hard switch. */
export function BotControls({
  canAdd,
  canRemove,
  difficulty,
  onAdd,
  onRemove,
  onDifficulty,
}: {
  canAdd: boolean;
  canRemove: boolean;
  difficulty: string;
  onAdd: () => void;
  onRemove: () => void;
  onDifficulty: (level: "easy" | "medium" | "hard") => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" disabled={!canAdd} onClick={onAdd} aria-label="Add bot">
        <PlusIcon />
        <BotIcon />
      </Button>
      <Button size="sm" variant="outline" disabled={!canRemove} onClick={onRemove} aria-label="Remove bot">
        <MinusIcon />
        <BotIcon />
      </Button>
      <div className="ml-auto flex items-center gap-0.5 rounded-md bg-black/25 p-0.5 shadow-[inset_0_2px_4px_rgb(0_0_0/0.5)]">
        {(["easy", "medium", "hard"] as const).map((level) => (
          <Button
            key={level}
            size="xs"
            variant="outline"
            data-pressed={difficulty === level ? "" : undefined}
            className="capitalize data-pressed:[--face:#e9c46a]"
            onClick={() => onDifficulty(level)}
          >
            {level}
          </Button>
        ))}
      </div>
    </div>
  );
}
