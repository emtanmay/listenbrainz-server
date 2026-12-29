import * as React from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { ambientQueueAtom } from "../../src/common/brainzplayer/BrainzPlayerAtoms";
import APIService from "../../src/utils/APIService";
import PlaylistPage, {
  syncShuffledTracksWithPlaylist,
} from "../../src/playlists/Playlist";
import * as playlistPageProps from "../__mocks__/playlistPageProps.json";
import { MUSICBRAINZ_JSPF_PLAYLIST_EXTENSION } from "../../src/playlists/utils";
import {
  renderWithProviders,
  textContentMatcher,
} from "../test-utils/rtl-test-utils";
import { ReactQueryWrapper } from "../test-react-query";

jest.mock("../../src/utils/SearchTrackOrMBID");

jest.unmock("react-toastify");

const { playlist } = playlistPageProps;

const router = createMemoryRouter(
  [
    {
      path: "/playlist/:playlistID/",
      element: <PlaylistPage />,
      loader: () => ({
        playlist,
      }),
    },
  ],
  {
    initialEntries: ["/", "/playlist/123"],
    initialIndex: 1,
  }
);

describe("PlaylistPage", () => {
  it("renders correctly", () => {
    renderWithProviders(
      <RouterProvider router={router} />,
      {},
      {
        wrapper: ReactQueryWrapper,
      },
      false
    );
    screen.getByTestId("playlist");
    screen.getByText(textContentMatcher("1980s flashback jams"));
    screen.getByText(textContentMatcher("Your lame 80s music"));
  });

  it("hides exportPlaylistToSpotify button if playlist permissions are absent", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <RouterProvider router={router} />,
      {},
      { wrapper: ReactQueryWrapper },
      false
    );
    await user.click(screen.getByRole("button", { name: /options/i }));
    // Button exists but is disabled when permissions are missing
    const exportButton = screen.getByRole("button", {
      name: /export to spotify/i,
    });
    expect(exportButton).toHaveClass("disabled");
  });

  it("shows exportPlaylistToSpotify button if playlist permissions are present", async () => {
    const user = userEvent.setup();
    const alternativeContextMock = {
      spotifyAuth: {
        access_token: "heyo",
        refresh_token: "news",
        permission: [
          "playlist-modify-public",
          "playlist-modify-private",
          "streaming",
        ] as Array<SpotifyPermission>,
      },
    };
    renderWithProviders(
      <RouterProvider router={router} />,
      alternativeContextMock,
      { wrapper: ReactQueryWrapper },
      false
    );
    await user.click(screen.getByRole("button", { name: /options/i }));
    screen.getByText("Export to Spotify", { exact: false });
  });

  it("sorts playlist tracks in the UI", async () => {
    const makeTrack = (
      id: string,
      title: string,
      creator: string,
      addedAt: string
    ): JSPFTrack => ({
      id,
      identifier: `https://musicbrainz.org/recording/${id}`,
      title,
      creator,
      extension: {
        "https://musicbrainz.org/doc/jspf#track": {
          added_by: "tester",
          added_at: addedAt,
        },
      },
    });

    const playlistForSortTest: JSPFObject = {
      playlist: {
        creator: "tester",
        identifier:
          "https://listenbrainz.org/playlist/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        date: "2026-01-01T00:00:00Z",
        title: "Sort test playlist",
        track: [
          makeTrack(
            "11111111-1111-1111-1111-111111111111",
            "Zoo",
            "Bravo",
            "2026-01-01T00:00:00Z"
          ),
          makeTrack(
            "22222222-2222-2222-2222-222222222222",
            "Alpha",
            "Charlie",
            "2026-03-02T00:00:00Z"
          ),
          makeTrack(
            "33333333-3333-3333-3333-333333333333",
            "Mango",
            "Able",
            "2026-04-03T00:00:00Z"
          ),
        ],
        extension: {
          [MUSICBRAINZ_JSPF_PLAYLIST_EXTENSION]: {
            public: true,
            collaborators: [],
          },
        },
      },
    };

    const sortRouter = createMemoryRouter(
      [
        {
          path: "/playlist/:playlistID/",
          element: <PlaylistPage />,
          loader: () => ({
            playlist: playlistForSortTest,
            coverArtGridOptions: [],
            coverArt: null,
          }),
        },
      ],
      {
        initialEntries: ["/playlist/sort-test/"],
      }
    );

    renderWithProviders(
      <RouterProvider router={sortRouter} />,
      {},
      { wrapper: ReactQueryWrapper },
      false
    );

    await screen.findByTestId("playlist");

    const knownTitles = ["Zoo", "Alpha", "Mango"];

    const getRenderedTitles = async () => {
      const listens = await screen.findAllByTestId("listen");

      return listens.map((listen) => {
        return (
          knownTitles.find((title) => within(listen).queryByText(title)) ?? null
        );
      });
    };

    const user = userEvent.setup();
    const sortSelect = screen.getByRole("combobox");

    const expectSortedOrder = async (
      option: string,
      expectedTitles: string[]
    ) => {
      await user.selectOptions(sortSelect, option);
      expect(await getRenderedTitles()).toEqual(expectedTitles);
    };

    // Default order
    expect(await getRenderedTitles()).toEqual(["Zoo", "Alpha", "Mango"]);

    await expectSortedOrder("Title (A-Z)", ["Alpha", "Mango", "Zoo"]);

    await expectSortedOrder("Artist (A-Z)", ["Mango", "Zoo", "Alpha"]);

    await expectSortedOrder("Recently Added", ["Mango", "Alpha", "Zoo"]);
  });
});

describe("syncShuffledTracksWithPlaylist", () => {
  const track = (mbid: string, title: string): JSPFTrack => ({
    identifier: [`https://musicbrainz.org/recording/${mbid}`],
    title,
    creator: "Artist",
  });
  const a1 = track("aaaaaaaa-0000-4000-8000-000000000000", "A");
  const a2 = track("aaaaaaaa-0000-4000-8000-000000000000", "A again");
  const b = track("bbbbbbbb-0000-4000-8000-000000000000", "B");
  const c = track("cccccccc-0000-4000-8000-000000000000", "C");

  it("keeps the shuffled order, drops removed tracks and appends added ones", () => {
    expect(syncShuffledTracksWithPlaylist([c, a1, b], [a1, b, c])).toEqual([
      c,
      a1,
      b,
    ]);
    expect(syncShuffledTracksWithPlaylist([c, a1, b], [a1, c])).toEqual([
      c,
      a1,
    ]);
  });

  it("keeps each occurrence of a recording that is in the playlist twice", () => {
    expect(syncShuffledTracksWithPlaylist([b, a1], [a1, b, a2])).toEqual([
      b,
      a1,
      a2,
    ]);
    expect(syncShuffledTracksWithPlaylist([a2, b, a1], [a1, b])).toEqual([
      a1,
      b,
    ]);
  });
});

describe("Playlist track removal", () => {
  const removeAction = { name: "Remove from playlist" };

  async function renderDuplicates({
    shouldSucceed = true,
    name = playlist.playlist.creator,
    adjacent = false,
  } = {}) {
    const api = new APIService("");
    const remove = jest.spyOn(api, "deletePlaylistItems");
    const track = playlist.playlist.track[0];
    const middle = {
      ...track,
      identifier:
        "https://musicbrainz.org/recording/22222222-2222-2222-2222-222222222222",
      title: "Middle track",
    };
    const savedTracks = adjacent
      ? [track, track, middle]
      : [track, middle, track];
    if (shouldSucceed) {
      remove.mockImplementation(
        async (_token, _playlist, _recording, index) => {
          savedTracks.splice(index, 1);
          return 200;
        }
      );
    } else {
      remove.mockRejectedValue(new Error("Removal failed"));
    }
    const loader = jest.fn(() => ({
      playlist: {
        playlist: {
          ...playlist.playlist,
          track: savedTracks.map((savedTrack) => ({ ...savedTrack })),
        },
      },
    }));
    const removalRouter = createMemoryRouter(
      [{ path: "/playlist/:playlistID/", element: <PlaylistPage />, loader }],
      { initialEntries: ["/playlist/123/"] }
    );
    const store = createStore();
    renderWithProviders(
      <Provider store={store}>
        <RouterProvider router={removalRouter} />
      </Provider>,
      { APIService: api, currentUser: { name, auth_token: "test", id: 1 } },
      { wrapper: ReactQueryWrapper },
      false
    );
    await screen.findByTestId("playlist");
    return { remove, loader, store };
  }

  it("removes the selected occurrence of a repeated recording", async () => {
    const { remove, loader, store } = await renderDuplicates();
    const sizes: number[] = [];
    const unsubscribe = store.sub(ambientQueueAtom, () => {
      sizes.push(store.get(ambientQueueAtom).length);
    });
    await userEvent.click(screen.getAllByRole("menuitem", removeAction)[2]);
    expect(remove).toHaveBeenCalledWith(
      "test",
      "4245ccd3-4f0d-4276-95d6-2e09d87b5546",
      "385f4381-0f6d-47a0-bc56-07570374f650",
      2
    );
    unsubscribe();
    expect(sizes).not.toContain(1);
    expect(store.get(ambientQueueAtom)).toHaveLength(2);
    expect(loader).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(screen.getAllByTestId("listen")).toHaveLength(2)
    );
    const rows = screen.getAllByTestId("listen");
    expect(rows[0]).toHaveTextContent("Vibe Killer");
    expect(rows[1]).toHaveTextContent("Middle track");
  });

  it("uses the playlist index when removing a shuffled track", async () => {
    const { remove } = await renderDuplicates({ adjacent: true });
    // Shuffle [A1, A2, B] into [A2, B, A1].
    const random = jest.spyOn(Math, "random").mockReturnValue(0);
    try {
      await userEvent.selectOptions(
        screen.getByRole("combobox", { name: "Sort playlist tracks by" }),
        "shuffle"
      );
    } finally {
      random.mockRestore();
    }
    await userEvent.click(screen.getAllByRole("menuitem", removeAction)[0]);
    expect(remove).toHaveBeenCalledWith(
      "test",
      "4245ccd3-4f0d-4276-95d6-2e09d87b5546",
      "385f4381-0f6d-47a0-bc56-07570374f650",
      1
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("listen")).toHaveLength(2)
    );
    const rows = screen.getAllByTestId("listen");
    expect(rows[0]).toHaveTextContent("Middle track");
    expect(rows[1]).toHaveTextContent("Vibe Killer");
  });

  it("keeps all tracks when removal fails", async () => {
    const { remove, loader } = await renderDuplicates({ shouldSucceed: false });
    await userEvent.click(screen.getAllByRole("menuitem", removeAction)[2]);
    expect(await screen.findByText("Removal failed")).toBeInTheDocument();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId("listen")).toHaveLength(3);
  });

  it("hides removal from read-only viewers", async () => {
    await renderDuplicates({ name: "viewer" });
    expect(screen.getAllByTestId("listen")).toHaveLength(3);
    expect(screen.queryAllByRole("menuitem", removeAction)).toHaveLength(0);
  });
});
