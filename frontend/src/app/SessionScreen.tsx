// The centre column of `/sessions/:id` (feature 011, step 009, D17): the session's own
// screen — a header plus the session stream (013 step 007: the settled record, the ruler,
// the kind switch, the zone and the composer, in `SessionStream`, which owns and loads its
// own state); 016 step 006 makes the ready render the note wall's home (`NoteWallLayout`,
// with 015's `MemoChainSection` inside the wall). The screen holds no
// business logic of its own: it creates one `SessionScreenState` (this step) with `useState`
// and calls that module's one effect. `CharacterScreen.tsx` (009 step 007) is the template.
//
// The session comes from one `GET /api/sessions/{id}` and never from the workspace
// `SessionsState`: that list is the tree's working list, and an archived session reached by
// URL is not in it. Reading never bumps `last_used_at` (D3). The workspace `CharactersState`
// is read ONLY to label the character link — when it does not hold that character the link
// text is the neutral "Character" and no second request is made for a name (D17).
//
// Deliberately absent, per D5 / D17 / D18: any Archive, Restore or "Actions for …" control
// (archiving a session lives on the character screen only), the wall outside the ready
// branch (016 D1), and any notification API import — the failure branch renders its one
// fixed sentence inline with a Retry. The header's title-row button is 016's "Open notes".
// 017's `SessionConfigBar` (model picker, tool badges, gear) is not in the header: fast/020
// (DEC-F020-1) hands it to `SessionStream`'s `aboveComposer` slot, directly above the composer.
// Feature 034, step 006 (DEC-034-10/-11/-14): the title row also carries "Rename session",
// which swaps the title for the in-place `SessionNameEditor`; the answer is applied to this
// screen's session and to the workspace `SessionsState` threaded in as `sessions`.
//
// Feature 029, step 006 (D8): the screen is also the chain's only reader of the URL's search
// parameters — `?entry=<message id>`, handed down as the stream's focus entry, and
// `?notes=open`, which opens the note wall on arrival. `SessionStream` and `StreamRecord`
// deliberately use no router hook of their own (029 decision 9).
import type * as React from "react";
import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMediaQuery } from "@mantine/hooks";
import { IconEdit, IconNotes } from "@tabler/icons-react";
import {
  Anchor,
  Badge,
  Button,
  Center,
  Container,
  Group,
  Loader,
  Stack,
  Text,
  Title,
} from "@mantine/core";

import type { CharactersState } from "./charactersState";
import type { SessionsState } from "./sessionsState";
import type { LayoutStorage } from "./workspaceLayout";
import { isSessionArchived } from "./sessionsApi";
import { sessionLabel } from "./sessionLabel";
import { SessionScreenState, loadSessionScreen } from "./sessionScreenState";
import { SessionStream } from "./SessionStream";
import { MemoChainSection } from "./MemoChainSection";
import { NoteWallLayout } from "./NoteWallLayout";
import { createNoteWallState, isWallVisible, openWall } from "./noteWallState";
import { NARROW_VIEWPORT_QUERY } from "./shellState";
import { SessionConfigState, sendBlockedReason } from "./sessionConfigState";
import { SessionConfigBar } from "./SessionConfigBar";
import { IconButton } from "../shared/IconButton";
import { isFirstReplyState } from "./firstReply";
import { SessionRenameState, beginRename, commitRename } from "./sessionRenameState";
import { SessionNameEditor } from "./SessionNameEditor";

/** The link text when the workspace list does not hold this session's character (D17). */
const UNKNOWN_CHARACTER = "Character";

/**
 * 029 `006`, D8 — the landing parameters this screen honours, and the only value that means
 * anything. `ENTRY_PARAM` carries a message id, handed to the stream as its focus entry;
 * `NOTES_PARAM` with exactly `NOTES_OPEN_VALUE` opens the note wall on arrival. Neither is
 * removed from the URL after use, and any other value is the same as absence.
 */
const ENTRY_PARAM = "entry";
const NOTES_PARAM = "notes";
const NOTES_OPEN_VALUE = "open";

export type SessionScreenProps = {
  /** The `:id` route parameter verbatim. A string, never parsed. */
  sessionId: string;
  /**
   * The one workspace characters state `App` creates (009 D11), read only — it supplies the
   * character link's text when it already holds that character, and nothing is fetched when
   * it does not (D17). The screen never writes to it.
   */
  characters: CharactersState;
  /**
   * The one workspace sessions state `App` creates (011 D15), threaded here by `SessionRoute`
   * (DEC-034-14). A successful rename from the header applies the server's returned session
   * to it, so the tree row relabels from the same answer (DEC-034-11). Required.
   */
  sessions: SessionsState;
  /**
   * The persisted-layout storage `App` holds, or `null` (016 D2). The note wall reads its
   * pin from it and writes pin changes to it. Required.
   */
  storage: LayoutStorage | null;
};

/**
 * The session's own screen: the header (character link, session-label heading or the in-place
 * name editor, the "Rename session" button, setup label and the "Archived" badge) plus the
 * session stream, with the loading, not-found and failed branches. Keyed by the session id by
 * `SessionRoute`, so each session gets fresh state. A rename sends one `PATCH` and nothing
 * else: no re-list and no re-read (DEC-034-11).
 */
export const SessionScreen = observer(function SessionScreen(
  props: SessionScreenProps,
): React.JSX.Element {
  const { characters, sessions, storage } = props;
  // Created once, never with `useMemo`; `SessionRoute` keys the screen by the session id, so
  // a different session builds fresh screen state rather than reusing this one.
  const [state] = useState(() => new SessionScreenState(props.sessionId));
  // 016 D2: one wall state per mount (pin re-read from the record, `open` starts false).
  // Hooks run in every branch; only the ready branch renders anything from them.
  const [wall] = useState(() => createNoteWallState(storage));
  // 017 D16: one configuration state shared by the configuration bar (above the composer,
  // fast/020) and the composer's Send gate.
  // The screen makes no request for it; the bar loads it when it mounts (ready render only).
  const [configState] = useState(() => new SessionConfigState(props.sessionId));
  const narrow =
    useMediaQuery(NARROW_VIEWPORT_QUERY, false, { getInitialValueInEffect: false }) ?? false;
  const controllerRef = useRef<AbortController | null>(null);
  // DEC-034-11: the header's own rename state, one per mount (the screen is keyed by the
  // session id). An aborted commit leaves `pending` set, so this state is never reused after
  // its controller aborts — the abort happens only on unmount, which discards it too.
  const [renameState] = useState(() => new SessionRenameState());
  const renameControllerRef = useRef<AbortController | null>(null);

  // 029 `006` (D8): the landing parameters. This screen is the chain's only reader of the URL
  // — it has a router, while `SessionStream` and `StreamRecord` deliberately use no router
  // hook (decision 9), so the focus entry travels down as a plain prop.
  const [searchParams] = useSearchParams();
  // The message id verbatim, or null when absent. Never parsed; an id naming no loaded entry
  // simply matches nothing downstream.
  const focusEntryId = searchParams.get(ENTRY_PARAM);
  const notesParam = searchParams.get(NOTES_PARAM);

  // fast/004 D2/D3: whether this arrival carried the character page's first-reply marker,
  // captured once for this session id (the screen is keyed by it) so clearing the marker
  // below never drops the intent before the stream's load resolves.
  const location = useLocation();
  const navigate = useNavigate();
  const [firstReply] = useState(() => isFirstReplyState(location.state));
  const markerPresent = isFirstReplyState(location.state);

  // fast/004 D2: consume the marker at once — replace this history entry with the same path,
  // search and hash and no state, so a reload, Back/Forward or re-render never fires again.
  useEffect(() => {
    if (markerPresent) {
      void navigate(
        { pathname: location.pathname, search: location.search, hash: location.hash },
        { replace: true, state: null },
      );
    }
  }, [markerPresent, navigate, location.pathname, location.search, location.hash]);

  // 029 `006` (decision 11): OPEN-ONLY. `notes=open` opens the wall on arrival, in place of
  // the closed-on-mount default; absence, any other value and every later in-entry navigation
  // leave the wall exactly as it is — nothing here ever closes it, and the pin is untouched.
  useEffect(() => {
    if (notesParam === NOTES_OPEN_VALUE) {
      openWall(wall);
    }
  }, [notesParam, wall]);

  // One read on mount; the controller aborts on unmount so a late response writes nothing.
  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    void loadSessionScreen(state, controller.signal);
    return () => {
      controller.abort();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [state]);

  // The rename's own controller, aborted on unmount so a late answer writes to neither the
  // screen state nor the workspace list.
  useEffect(() => {
    const controller = new AbortController();
    renameControllerRef.current = controller;
    return () => {
      controller.abort();
      if (renameControllerRef.current === controller) {
        renameControllerRef.current = null;
      }
    };
  }, [renameState]);

  const retry = (): void => {
    void loadSessionScreen(state, controllerRef.current?.signal);
  };

  /**
   * The editor's commit wiring (Enter / blur). `commitRename` applies the answer to the
   * workspace list itself; the callback only swaps this screen's session for the returned
   * row. It runs inside `commitRename`'s action and is a plain, non-throwing field write —
   * a throw there would leave the list updated while the editor shows the failure sentence.
   */
  const commitHeaderRename = (): void => {
    void commitRename(
      renameState,
      sessions,
      (renamed) => {
        state.session = renamed;
      },
      renameControllerRef.current?.signal,
    );
  };

  // The 404 is terminal: retrying an id that is not ours cannot start answering, so this
  // branch carries no Retry (and nothing anywhere notifies — D18).
  if (state.status === "not-found") {
    return (
      <Container size="md" py="md">
        <Text>Session not found</Text>
      </Container>
    );
  }

  if (state.status === "failed") {
    return (
      <Container size="md" py="md">
        <Stack gap="md" align="flex-start">
          <Text>Could not load the session</Text>
          <Button onClick={retry}>Retry</Button>
        </Stack>
      </Container>
    );
  }

  const session = state.session;
  // "idle" and "loading" both show the loader; so would the impossible ready-without-a-row,
  // which keeps the ready render free of a null branch.
  if (state.status !== "ready" || session === null) {
    return (
      <Container size="md" py="md">
        <Center py="xl">
          <Loader />
        </Center>
      </Container>
    );
  }

  // D17: the name only when the workspace list already holds that character, matched by
  // string equality on the id — never a second request just for a label.
  const character = characters.characters.find((row) => row.id === session.character_id);
  const characterName = character === undefined ? UNKNOWN_CHARACTER : character.name;

  // 016 D1/D3: the ready render is the wall's home — header + stream in the stream column,
  // the chain section in the always-mounted wall.
  const stream = (
    <Container size="md" py="md">
      <Stack gap="md">
        <Stack gap="xs">
          {/* The link works either way: its target is the session's own `character_id`,
              used verbatim, and only its text depends on the loaded list. */}
          <Anchor component={Link} to={`/characters/${session.character_id}`}>
            {characterName}
          </Anchor>
          <Group gap="sm">
            {/* DEC-034-10: while this session is being renamed the editor takes the title's
                place, and the button is withdrawn (it would only re-open the open editor). */}
            {renameState.editingId === session.id ? (
              <SessionNameEditor state={renameState} onCommit={commitHeaderRename} />
            ) : (
              <>
                {/* US-150: the heading is the session label — its name, else its local
                    start date in the browser's own zone (no zone argument is passed). */}
                <Title order={2}>{sessionLabel(session)}</Title>
                {/* DEC-034-10: offered on archived sessions too — the backend renames them. */}
                <IconButton
                  icon={IconEdit}
                  label="Rename session"
                  sizeVariant="inline"
                  onClick={() => {
                    beginRename(renameState, session);
                  }}
                />
              </>
            )}
            {/* US-088: the setup's name beside the label, and nothing at all where it
                would be when the session has none. */}
            {session.setup_name !== null && (
              <Text size="sm" c="dimmed">
                {session.setup_name}
              </Text>
            )}
            {/* D5: an archived session reached by URL says so — and still offers no
                archive or restore control of its own. */}
            {isSessionArchived(session) && (
              <Badge color="gray" variant="light">
                Archived
              </Badge>
            )}
            {/* 016 D10: the wall's open control, only while the wall is not visible. */}
            {!isWallVisible(wall, narrow) && (
              <IconButton
                icon={IconNotes}
                label="Open notes"
                onClick={() => {
                  openWall(wall);
                }}
              />
            )}
          </Group>
        </Stack>
        {/* 013 D13: the stream (record, ruler, kind switch, zone, composer) — for archived
            sessions too (R6). "No entries yet." is now the record's empty line. 017 D17: the
            Send gate's reason comes from the configuration state. fast/020 (DEC-F020-1,
            DEC-F020-3): the configuration bar rides in the stream's slot right above the
            composer, so it mounts — and starts its reads — only once the stream is ready. */}
        <SessionStream
          sessionId={props.sessionId}
          sendBlockedReason={sendBlockedReason(configState)}
          aboveComposer={<SessionConfigBar state={configState} />}
          focusEntryId={focusEntryId}
          firstReply={firstReply}
          storage={storage}
        />
      </Stack>
    </Container>
  );

  return (
    <NoteWallLayout
      state={wall}
      narrow={narrow}
      storage={storage}
      stream={stream}
      // 016 D4: 015's chain section, moved from the main column into the wall.
      wall={<MemoChainSection sessionId={props.sessionId} />}
    />
  );
});

export type SessionRouteProps = {
  /** Passed straight through to `SessionScreen`. */
  characters: CharactersState;
  /** The workspace sessions state, passed straight through to `SessionScreen` (DEC-034-14). */
  sessions: SessionsState;
  /** Passed straight through to `SessionScreen` (016 D2). */
  storage: LayoutStorage | null;
};

/**
 * The `/sessions/:id` element: reads the `:id` parameter (a string, used verbatim — nothing
 * parses it) and renders `SessionScreen` for it, keyed by the id so moving between sessions
 * in-entry builds a fresh screen state and a fresh load rather than showing the previous
 * session's header.
 */
export function SessionRoute(props: SessionRouteProps): React.JSX.Element {
  const { characters, sessions, storage } = props;
  const params = useParams();
  const sessionId = params.id ?? "";

  return (
    <SessionScreen
      key={sessionId}
      sessionId={sessionId}
      characters={characters}
      sessions={sessions}
      storage={storage}
    />
  );
}
