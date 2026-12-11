import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  Car,
  Compass,
  ExternalLink,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  RotateCcw,
  Route,
  Search,
  Sparkles,
  Star,
  TrainFront,
  X,
} from 'lucide-react';
import type { LanguageFocus } from '../types/app';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const ERBIL_CENTER: google.maps.LatLngLiteral = { lat: 36.1911, lng: 44.0092 };

const QUICK_CATEGORIES: Array<{ id: string; label: string; query: string }> = [
  { id: 'restaurants', label: 'چێشتخانەکان', query: 'restaurants' },
  { id: 'hospitals', label: 'نەخۆشخانە', query: 'hospital' },
  { id: 'cafes', label: 'کافێ', query: 'cafe' },
  { id: 'hotels', label: 'هۆتێل', query: 'hotel' },
  { id: 'gas', label: 'بەنزینخانە', query: 'gas station' },
  { id: 'universities', label: 'زانکۆ', query: 'university' },
];

export interface SelectedMapPlace {
  id: string;
  name: string;
  address: string;
  location: google.maps.LatLngLiteral;
  rating?: number | null;
  userRatingCount?: number | null;
  googleMapsURI?: string | null;
  phone?: string | null;
  websiteURI?: string | null;
}

interface RouteSummaryInfo {
  distanceMeters: number;
  durationMillis: number;
  travelMode: google.maps.TravelModeString;
}

export interface ExternalMapSearchTrigger {
  id: string;
  query: string;
}

interface GoogleMapsPanelProps {
  language: LanguageFocus;
  onAskAiAboutPlace: (prompt: string) => void;
  externalSearchTrigger?: ExternalMapSearchTrigger | null;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const status = (err as { status?: unknown })?.status;
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('Quota')
  );
}

function reportQuotaIfNeeded(err: unknown) {
  if (isQuotaError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function serializeRouteEndpoint(
  value: string | google.maps.LatLngLiteral | null
): string {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  return `${value.lat.toFixed(6)},${value.lng.toFixed(6)}`;
}

interface RouteDisplayProps {
  origin: string | google.maps.LatLngLiteral | null;
  destination: string | google.maps.LatLngLiteral | null;
  travelMode: google.maps.TravelModeString;
  onRouteComputed: (summary: RouteSummaryInfo | null, errorMsg: string | null) => void;
  onLoadingChange: (loading: boolean) => void;
}

const RouteLayer: React.FC<RouteDisplayProps> = ({
  origin,
  destination,
  travelMode,
  onRouteComputed,
  onLoadingChange,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;
  } | null>(null);

  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const onRouteComputedRef = useRef(onRouteComputed);
  const onLoadingChangeRef = useRef(onLoadingChange);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onRouteComputedRef.current = onRouteComputed;
    onLoadingChangeRef.current = onLoadingChange;
  });

  const originKey = serializeRouteEndpoint(origin);
  const destinationKey = serializeRouteEndpoint(destination);

  useEffect(() => {
    if (!originKey || !destinationKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onLoadingChangeRef.current(false);
      onRouteComputedRef.current(null, null);
      return;
    }

    if (!routesLib || !map) {
      return;
    }

    const requestKey = `${originKey}->${destinationKey}:${travelMode}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      onLoadingChangeRef.current(false);
      return;
    }

    let cancelled = false;
    let activePromise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originRef.current!,
        destination: destinationRef.current!,
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onLoadingChangeRef.current(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingChangeRef.current(false);

        if (!routes || routes.length === 0) {
          onRouteComputedRef.current(null, 'هیچ ڕێگایەک لە نێوان ئەم دوو خاڵەدا نەدۆزرایەوە.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#2563eb',
            strokeWeight: 6,
            strokeOpacity: 0.9,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        onRouteComputedRef.current(
          {
            distanceMeters: primaryRoute.distanceMeters ?? 0,
            durationMillis: primaryRoute.durationMillis ?? 0,
            travelMode,
          },
          null
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingChangeRef.current(false);
        reportQuotaIfNeeded(err);
        onRouteComputedRef.current(
          null,
          err instanceof Error ? err.message : 'حسابکردنی ڕێگا سەرکەوتوو نەبوو.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationKey, travelMode]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

interface MarkerWithWindowProps {
  place: SelectedMapPlace;
  isSelected: boolean;
  onSelect: (place: SelectedMapPlace, marker: google.maps.marker.AdvancedMarkerElement | null) => void;
}

const PlaceAdvancedMarker: React.FC<MarkerWithWindowProps> = ({
  place,
  isSelected,
  onSelect,
}) => {
  const [markerEl, setMarkerEl] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);

  return (
    <AdvancedMarker
      ref={setMarkerEl}
      position={place.location}
      title={place.name}
      zIndex={isSelected ? 100 : 10}
      onClick={() => onSelect(place, markerEl)}
    >
      <Pin
        background={isSelected ? '#2563eb' : '#ef4444'}
        borderColor="#ffffff"
        glyphColor="#ffffff"
        scale={isSelected ? 1.2 : 1}
      />
    </AdvancedMarker>
  );
};

const MapsWorkspaceInner: React.FC<GoogleMapsPanelProps> = ({
  onAskAiAboutPlace,
  externalSearchTrigger,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const apiStatus = useApiLoadingStatus();

  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [isSearchingText, setIsSearchingText] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [placesList, setPlacesList] = useState<SelectedMapPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<SelectedMapPlace | null>(null);
  const [selectedMarkerEl, setSelectedMarkerEl] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);

  const [userLocation, setUserLocation] = useState<google.maps.LatLngLiteral | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [originText, setOriginText] = useState('');
  const [routeOrigin, setRouteOrigin] = useState<string | google.maps.LatLngLiteral | null>(null);
  const [routeDestination, setRouteDestination] = useState<google.maps.LatLngLiteral | null>(null);
  const [travelMode, setTravelMode] = useState<google.maps.TravelModeString>('DRIVING');
  const [routeSummary, setRouteSummary] = useState<RouteSummaryInfo | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [isComputingRoute, setIsComputingRoute] = useState(false);
  const [directionsOpen, setDirectionsOpen] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastAutoKeyRef = useRef<string | null>(null);
  const mapCenterRef = useRef<google.maps.LatLngLiteral>(ERBIL_CENTER);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastAutoKeyRef.current = null;
    setSuggestions([]);
  }, []);

  // Debounced Places (New) Autocomplete using AutocompleteSuggestion + SessionToken
  useEffect(() => {
    if (!placesLib) return;
    const trimmed = searchInput.trim();
    if (!trimmed) {
      lastAutoKeyRef.current = null;
      setSuggestions([]);
      setIsLoadingSuggestions(false);
      setSearchError(null);
      return;
    }

    const reqKey = `${trimmed}::${retryTick}`;
    if (lastAutoKeyRef.current === reqKey) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastAutoKeyRef.current = reqKey;
      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoadingSuggestions(true);
      setSearchError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
        locationBias: {
          center: mapCenterRef.current,
          radius: 40_000,
        },
      })
        .then((res) => {
          if (cancelled) return;
          setSuggestions(res.suggestions || []);
          setIsLoadingSuggestions(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          reportQuotaIfNeeded(err);
          setSuggestions([]);
          setIsLoadingSuggestions(false);
          setSearchError(
            err instanceof Error
              ? err.message
              : 'گەڕان بۆ شوێنەکان سەرکەوتوو نەبوو.'
          );
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, searchInput, retryTick]);

  const toSelectedPlace = (p: google.maps.places.Place): SelectedMapPlace | null => {
    const loc = p.location;
    if (!loc) return null;
    return {
      id: p.id || `${loc.lat()},${loc.lng()}`,
      name: p.displayName || 'شوێنی هەڵبژێردراو',
      address: p.formattedAddress || '',
      location: { lat: loc.lat(), lng: loc.lng() },
      rating: p.rating,
      userRatingCount: p.userRatingCount,
      googleMapsURI: p.googleMapsURI,
      phone: p.nationalPhoneNumber,
      websiteURI: p.websiteURI,
    };
  };

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    try {
      setSearchError(null);
      await place.fetchFields({
        fields: [
          'displayName',
          'formattedAddress',
          'location',
          'viewport',
          'rating',
          'userRatingCount',
          'googleMapsURI',
          'nationalPhoneNumber',
          'websiteURI',
        ],
      });
      resetSession();
      setSearchInput(place.displayName || '');

      const mapped = toSelectedPlace(place);
      if (mapped) {
        setPlacesList([mapped]);
        setSelectedPlace(mapped);
        setInfoOpen(true);
        if (map) {
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else {
            map.panTo(mapped.location);
            map.setZoom(15);
          }
        }
      }
    } catch (err: unknown) {
      reportQuotaIfNeeded(err);
      setSearchError(
        err instanceof Error ? err.message : 'وردەکاری شوێنەکە وەرنەگیرا.'
      );
    }
  };

  const handleTextSearch = async (overrideQuery?: string) => {
    if (!placesLib) return;
    const q = (overrideQuery ?? searchInput).trim();
    if (!q) return;

    setIsSearchingText(true);
    setSearchError(null);
    setSuggestions([]);
    try {
      const { places } = await placesLib.Place.searchByText({
        textQuery: q,
        fields: [
          'displayName',
          'formattedAddress',
          'location',
          'rating',
          'userRatingCount',
          'googleMapsURI',
          'nationalPhoneNumber',
          'websiteURI',
        ],
        locationBias: {
          center: mapCenterRef.current,
          radius: 35_000,
        },
        maxResultCount: 8,
      });

      const mapped = (places || [])
        .map(toSelectedPlace)
        .filter((x): x is SelectedMapPlace => Boolean(x));

      setPlacesList(mapped);
      if (mapped.length > 0) {
        setSelectedPlace(mapped[0]);
        setInfoOpen(true);
        if (map) {
          const bounds = new google.maps.LatLngBounds();
          mapped.forEach((item) => bounds.extend(item.location));
          if (mapped.length === 1) {
            map.panTo(mapped[0].location);
            map.setZoom(15);
          } else {
            map.fitBounds(bounds);
          }
        }
      } else {
        setSearchError('هیچ شوێنێکی گونجاو بۆ ئەم گەڕانە نەدۆزرایەوە.');
      }
    } catch (err: unknown) {
      reportQuotaIfNeeded(err);
      setSearchError(
        err instanceof Error ? err.message : 'گەڕان لە نەخشەدا سەرکەوتوو نەبوو.'
      );
    } finally {
      setIsSearchingText(false);
    }
  };

  const handleTextSearchRef = useRef(handleTextSearch);
  const lastExternalTriggerIdRef = useRef<string | null>(null);
  const externalTriggerId = externalSearchTrigger?.id ?? '';
  const externalTriggerQuery = externalSearchTrigger?.query ?? '';

  useEffect(() => {
    handleTextSearchRef.current = handleTextSearch;
  });

  useEffect(() => {
    if (!placesLib || !externalTriggerId || !externalTriggerQuery.trim()) return;
    if (lastExternalTriggerIdRef.current === externalTriggerId) return;
    lastExternalTriggerIdRef.current = externalTriggerId;
    setSearchInput(externalTriggerQuery);
    void handleTextSearchRef.current(externalTriggerQuery);
  }, [placesLib, externalTriggerId, externalTriggerQuery]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGpsError('وێبگەڕەکەت پشتگیری GPS ناکات.');
      return;
    }
    setIsLocating(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setUserLocation(coords);
        setIsLocating(false);
        if (map) {
          map.panTo(coords);
          map.setZoom(15);
        }
      },
      (err) => {
        setIsLocating(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'ڕێگە بە دەستگەیشتنی GPS نەدرا لە وێبگەڕەکەدا.'
            : 'نەتوانرا شوێنی ئێستات دیاری بکرێت.'
        );
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  };

  const handleStartDirections = (dest: SelectedMapPlace) => {
    setDirectionsOpen(true);
    setRouteDestination(dest.location);
    if (userLocation) {
      setOriginText('شوێنی ئێستام (GPS)');
      setRouteOrigin(userLocation);
    } else if (!originText.trim()) {
      setOriginText('Erbil Citadel');
      setRouteOrigin(ERBIL_CENTER);
    }
  };

  const handleComputeCustomRoute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlace) return;
    setRouteDestination(selectedPlace.location);
    if (originText.trim() === 'شوێنی ئێستام (GPS)' && userLocation) {
      setRouteOrigin(userLocation);
    } else if (originText.trim()) {
      setRouteOrigin(originText.trim());
    }
  };

  const formatDuration = (millis: number) => {
    const mins = Math.round(millis / 60_000);
    if (mins < 60) return `${mins} خولەک`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs} کاتژمێر و ${rem} خولەک` : `${hrs} کاتژمێر`;
  };

  const handleAskAiCurrentPlace = () => {
    if (!selectedPlace) return;
    const routeLine = routeSummary
      ? `\nماوەی ڕێگا: ${(routeSummary.distanceMeters / 1000).toFixed(1)} کم (${formatDuration(routeSummary.durationMillis)})`
      : '';
    const ratingLine =
      selectedPlace.rating != null
        ? `\nهەڵسەنگاندن: ${selectedPlace.rating} (${selectedPlace.userRatingCount ?? 0} پێداچوونەوە)`
        : '';
    onAskAiAboutPlace(
      `دەربارەی ئەم شوێنەی سەر نەخشەی گۆگڵ زانیاری و ڕێنمایی زیاترم پێ بدە:\nناو: ${selectedPlace.name}\nناونیشان: ${selectedPlace.address || 'دیارینەکراوە'}\nپۆتانەکان: ${selectedPlace.location.lat.toFixed(5)}, ${selectedPlace.location.lng.toFixed(5)}${ratingLine}${routeLine}`
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-white dark:bg-[#090d16]">
      {/* Side Search, Place Card & Route Controls */}
      <aside className="w-full lg:w-[380px] shrink-0 border-b lg:border-b-0 lg:border-l border-slate-200 dark:border-slate-800 bg-[#f8fafc] dark:bg-[#0f172a] overflow-y-auto p-4 space-y-4 max-h-[46dvh] lg:max-h-none">
        {/* Places (New) Search Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleTextSearch();
          }}
          className="space-y-2"
        >
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                dir="auto"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="گەڕان بۆ شوێن، نەخۆشخانە، چێشتخانە…"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-3.5 pe-9 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    resetSession();
                  }}
                  aria-label="سڕینەوە"
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={isSearchingText || !searchInput.trim()}
              className="min-h-[42px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              {isSearchingText ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>گەڕان</span>
            </button>
          </div>

          {/* Autocomplete Dropdown */}
          {(isLoadingSuggestions || suggestions.length > 0) && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
              {isLoadingSuggestions && (
                <div className="px-3.5 py-2.5 text-xs text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>پێشنیارەکان دەهێنرێن…</span>
                </div>
              )}
              {suggestions.map((sug, idx) => {
                const pred = sug.placePrediction;
                if (!pred) return null;
                return (
                  <button
                    key={pred.placeId || idx}
                    type="button"
                    onClick={() => void handleSelectSuggestion(sug)}
                    className="w-full text-right px-3.5 py-2.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-start gap-2.5 transition-colors"
                  >
                    <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                    <span className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-snug" dir="auto">
                      {pred.text.text}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </form>

        {/* GPS & Quick Nearby Chips */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleLocateMe}
              disabled={isLocating}
              className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5"
            >
              {isLocating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              ) : (
                <Compass className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              )}
              <span>شوێنی ئێستام (GPS)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (map) {
                  map.panTo(ERBIL_CENTER);
                  map.setZoom(12);
                }
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              هەولێر
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSearchInput(cat.label);
                  void handleTextSearch(cat.query);
                }}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-600 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors"
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {(searchError || gpsError) && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2.5 text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between gap-2">
            <span>{searchError || gpsError}</span>
            {searchError && (
              <button
                type="button"
                onClick={() => {
                  lastAutoKeyRef.current = null;
                  setRetryTick((t) => t + 1);
                }}
                className="shrink-0 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-semibold inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>دووبارە</span>
              </button>
            )}
          </div>
        )}

        {/* Selected Place Details Card */}
        {selectedPlace && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <h3 className="font-bold text-sm sm:text-base text-slate-950 dark:text-white leading-snug" dir="auto">
                  {selectedPlace.name}
                </h3>
                {selectedPlace.address && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed" dir="auto">
                    {selectedPlace.address}
                  </p>
                )}
              </div>
              {selectedPlace.rating != null && (
                <div className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-bold">
                  <Star className="w-3.5 h-3.5 fill-current" />
                  <span>{selectedPlace.rating.toFixed(1)}</span>
                </div>
              )}
            </div>

            {selectedPlace.phone && (
              <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5" dir="ltr">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                <span>{selectedPlace.phone}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleStartDirections(selectedPlace)}
                className="flex-1 min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Route className="w-3.5 h-3.5" />
                <span>ئاراستە و ڕێگا</span>
              </button>

              <button
                type="button"
                onClick={handleAskAiCurrentPlace}
                className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>پرسیار لە AI</span>
              </button>

              {selectedPlace.googleMapsURI && (
                <a
                  href={selectedPlace.googleMapsURI}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Maps</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Directions / Routes API Panel */}
        {directionsOpen && selectedPlace && (
          <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5 text-blue-600" />
                <span>دۆزینەوەی ڕێگا بۆ {selectedPlace.name}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setDirectionsOpen(false);
                  setRouteOrigin(null);
                  setRouteDestination(null);
                  setRouteSummary(null);
                  setRouteError(null);
                }}
                className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                داخستن
              </button>
            </div>

            <form onSubmit={handleComputeCustomRoute} className="space-y-2.5">
              <input
                type="text"
                dir="auto"
                value={originText}
                onChange={(e) => setOriginText(e.target.value)}
                placeholder="خاڵی دەستپێک (ناونیشان یان شوێنی ئێستا)…"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'DRIVING', label: 'ئۆتۆمبێل', icon: Car },
                    { id: 'WALKING', label: 'پیاسە', icon: Footprints },
                    { id: 'TRANSIT', label: 'گواستنەوە', icon: TrainFront },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setTravelMode(m.id)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 border transition-colors ${
                        travelMode === m.id
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="submit"
                disabled={isComputingRoute || !originText.trim()}
                className="w-full min-h-[38px] rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                {isComputingRoute ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>ڕێگا دەدۆزرێتەوە…</span>
                  </>
                ) : (
                  <>
                    <Route className="w-3.5 h-3.5" />
                    <span>نیشاندانی ڕێگا</span>
                  </>
                )}
              </button>
            </form>

            {routeSummary && (
              <div className="rounded-xl bg-blue-50 dark:bg-blue-950/40 px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-blue-900 dark:text-blue-200">
                <span>دووری: {(routeSummary.distanceMeters / 1000).toFixed(1)} کم</span>
                <span>کات: {formatDuration(routeSummary.durationMillis)}</span>
              </div>
            )}

            {routeError && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {routeError}
              </div>
            )}
          </div>
        )}

        {/* Multiple Search Results List */}
        {placesList.length > 1 && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              ئەنجامە دۆزراوەکان ({placesList.length})
            </div>
            <div className="space-y-1.5">
              {placesList.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedPlace(item);
                    setInfoOpen(true);
                    if (map) {
                      map.panTo(item.location);
                      map.setZoom(15);
                    }
                  }}
                  className={`w-full text-right p-2.5 rounded-xl border text-xs transition-colors ${
                    selectedPlace?.id === item.id
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate" dir="auto">
                    {item.name}
                  </div>
                  {item.address && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5" dir="auto">
                      {item.address}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-2 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          بەکارهێنانی نەخشە پەیڕەوی{' '}
          <a
            href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-blue-600"
          >
            مەرجەکانی بەکارهێنەری Google Maps
          </a>{' '}
          دەکات.
        </div>
      </aside>

      {/* Interactive 2D Google Map Canvas (explicit height guarantees zero collapse) */}
      <div className="relative flex-1 min-h-[380px] h-[54dvh] lg:h-full w-full">
        {(apiStatus === APILoadingStatus.FAILED ||
          apiStatus === APILoadingStatus.AUTH_FAILURE) && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-100/95 dark:bg-slate-950/95 p-6 text-center">
            <div className="max-w-md space-y-2">
              <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                نەتوانرا نەخشەی گۆگڵ باربکرێت. تکایە کلیلی نەخشە یان پەیوەندی ئینتەرنێت بپشکنە.
              </p>
            </div>
          </div>
        )}

        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={ERBIL_CENTER}
          defaultZoom={12}
          gestureHandling="greedy"
          style={{ width: '100%', height: '100%' }}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onCameraChanged={(ev) => {
            mapCenterRef.current = ev.detail.center;
          }}
        >
          {userLocation && (
            <AdvancedMarker position={userLocation} title="شوێنی ئێستام" zIndex={150}>
              <Pin background="#059669" borderColor="#ffffff" glyphColor="#ffffff" />
            </AdvancedMarker>
          )}

          {placesList.map((place) => (
            <PlaceAdvancedMarker
              key={place.id}
              place={place}
              isSelected={selectedPlace?.id === place.id}
              onSelect={(chosen, markerEl) => {
                setSelectedPlace(chosen);
                setSelectedMarkerEl(markerEl);
                setInfoOpen(true);
              }}
            />
          ))}

          {infoOpen && selectedPlace && selectedMarkerEl && (
            <InfoWindow
              anchor={selectedMarkerEl}
              onCloseClick={() => setInfoOpen(false)}
            >
              <div className="max-w-[220px] text-slate-900 space-y-1 p-1" dir="auto">
                <div className="font-bold text-sm">{selectedPlace.name}</div>
                {selectedPlace.address && (
                  <div className="text-xs text-slate-600">{selectedPlace.address}</div>
                )}
              </div>
            </InfoWindow>
          )}

          <RouteLayer
            origin={routeOrigin}
            destination={routeDestination}
            travelMode={travelMode}
            onLoadingChange={setIsComputingRoute}
            onRouteComputed={(summary, errMsg) => {
              setRouteSummary(summary);
              setRouteError(errMsg);
            }}
          />
        </GoogleMap>
      </div>
    </div>
  );
};

export const GoogleMapsPanel: React.FC<GoogleMapsPanelProps> = ({
  language,
  onAskAiAboutPlace,
  externalSearchTrigger,
}) => {
  if (!MAPS_API_KEY) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 p-6 space-y-2">
          <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            کلیلی Google Maps دانەنراوە
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            کلیلی VITE_GOOGLE_MAPS_API_KEY لە ژینگەی ئەپەکەدا چالاک نەکراوە.
          </p>
        </div>
      </div>
    );
  }

  const mapLanguage = language === 'ar' ? 'ar' : 'en';

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      language={mapLanguage}
      region="IQ"
      libraries={['places', 'marker', 'routes']}
    >
      <MapsWorkspaceInner
        language={language}
        onAskAiAboutPlace={onAskAiAboutPlace}
        externalSearchTrigger={externalSearchTrigger}
      />
    </APIProvider>
  );
};
