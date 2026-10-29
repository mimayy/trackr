package com.uniace.trackr.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class GeocodingServiceTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    @DisplayName("a full result is shortened to street, district and city")
    void shortAddress() throws Exception {
        JsonNode result = mapper.readTree("""
                {"display_name": "6750, Ayala Avenue, Bel-Air, Makati, Metro Manila, 1226, Philippines",
                 "address": {"house_number": "6750", "road": "Ayala Avenue", "suburb": "Bel-Air",
                             "city": "Makati", "state": "Metro Manila", "postcode": "1226",
                             "country": "Philippines"}}
                """);

        assertThat(GeocodingService.format(result)).contains("6750 Ayala Avenue, Bel-Air, Makati");
    }

    @Test
    @DisplayName("a named place leads the address")
    void namedPlace() throws Exception {
        JsonNode result = mapper.readTree("""
                {"address": {"amenity": "SM Megamall", "road": "EDSA", "suburb": "Wack-Wack",
                             "city": "Mandaluyong"}}
                """);

        assertThat(GeocodingService.format(result)).contains("SM Megamall, EDSA, Wack-Wack, Mandaluyong");
    }

    @Test
    @DisplayName("too little detail falls back to the full display name")
    void sparseResult() throws Exception {
        JsonNode result = mapper.readTree("""
                {"display_name": "Mandaue, Cebu, Philippines", "address": {"city": "Mandaue"}}
                """);

        assertThat(GeocodingService.format(result)).contains("Mandaue, Cebu, Philippines");
    }

    @Test
    @DisplayName("an error from the provider gives no address")
    void providerError() throws Exception {
        assertThat(GeocodingService.format(mapper.readTree("{\"error\": \"Unable to geocode\"}"))).isEmpty();
    }
}
