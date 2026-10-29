package com.uniace.trackr.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.uniace.trackr.config.TrackrProperties;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Turns a recorded position into a street address.
 *
 * <p>A convenience, never a gate: if the lookup is slow, refused or down, the
 * event is recorded without an address and the coordinates stand on their own.
 *
 * <p>Uses OpenStreetMap's Nominatim, whose usage policy asks for at most one
 * request a second and an identifying User-Agent. Positions are cached at about
 * 11 m resolution, so a team recording from the same office costs one lookup.
 */
@Service
public class GeocodingService {

    private static final Logger log = LoggerFactory.getLogger(GeocodingService.class);

    private static final int CACHE_SIZE = 1000;
    private static final long MIN_INTERVAL_MS = 1000;

    private final TrackrProperties properties;
    private final ObjectMapper objectMapper;
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();

    private final Map<String, String> cache = new LinkedHashMap<>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
            return size() > CACHE_SIZE;
        }
    };
    private long lastRequestAt;

    public GeocodingService(TrackrProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    /** @return the address, or empty when it is turned off or could not be found in time */
    public Optional<String> addressFor(double latitude, double longitude) {
        TrackrProperties.Geocoding config = properties.getGeocoding();
        if (!config.isEnabled()) {
            return Optional.empty();
        }

        String key = String.format(Locale.ROOT, "%.4f,%.4f", latitude, longitude);
        synchronized (cache) {
            String cached = cache.get(key);
            if (cached != null) {
                return Optional.of(cached);
            }
        }

        try {
            throttle();

            URI uri = URI.create(String.format(Locale.ROOT,
                    "%s?format=jsonv2&lat=%.6f&lon=%.6f&zoom=18&addressdetails=1&accept-language=en",
                    config.getUrl(), latitude, longitude));
            String agent = "Trackr@Uni-Ace attendance"
                    + (config.getContact().isBlank() ? "" : " (" + config.getContact().trim() + ")");

            HttpRequest request = HttpRequest.newBuilder(uri)
                    .timeout(Duration.ofMillis(config.getTimeoutMs()))
                    .header("User-Agent", agent)
                    .header("Accept", "application/json")
                    .GET()
                    .build();

            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() / 100 != 2) {
                log.warn("Address lookup returned HTTP {}", response.statusCode());
                return Optional.empty();
            }

            Optional<String> address = format(objectMapper.readTree(response.body()));
            address.ifPresent(found -> {
                synchronized (cache) {
                    cache.put(key, found);
                }
            });
            return address;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (Exception ex) {
            log.warn("Address lookup failed: {}", ex.getMessage());
            return Optional.empty();
        }
    }

    /** Spaces requests at least a second apart, as the provider's policy asks. */
    private synchronized void throttle() throws InterruptedException {
        long wait = lastRequestAt + MIN_INTERVAL_MS - System.currentTimeMillis();
        if (wait > 0) {
            Thread.sleep(wait);
        }
        lastRequestAt = System.currentTimeMillis();
    }

    /**
     * A short, readable address - street, barangay or district, city - rather
     * than Nominatim's full display name with region, postcode and country.
     */
    static Optional<String> format(JsonNode result) {
        if (result == null || result.has("error")) {
            return Optional.empty();
        }

        JsonNode parts = result.path("address");
        List<String> pieces = new ArrayList<>();

        String street = join(text(parts, "house_number"), first(parts, "road", "pedestrian", "footway"));
        add(pieces, first(parts, "amenity", "building", "shop", "office"));
        add(pieces, street);
        add(pieces, first(parts, "neighbourhood", "quarter", "suburb", "village", "hamlet"));
        add(pieces, first(parts, "city", "town", "municipality", "county"));

        String address = pieces.size() >= 2
                ? String.join(", ", pieces)
                : result.path("display_name").asText("");

        address = address.trim();
        if (address.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(address.length() > 300 ? address.substring(0, 300) : address);
    }

    private static String first(JsonNode parts, String... keys) {
        for (String key : keys) {
            String value = text(parts, key);
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    private static String text(JsonNode parts, String key) {
        JsonNode node = parts.get(key);
        if (node == null || node.isNull()) {
            return null;
        }
        String value = node.asText().trim();
        return value.isEmpty() ? null : value;
    }

    private static String join(String number, String road) {
        if (road == null) {
            return null;
        }
        return number == null ? road : number + " " + road;
    }

    private static void add(List<String> pieces, String value) {
        if (value != null && !pieces.contains(value)) {
            pieces.add(value);
        }
    }
}
