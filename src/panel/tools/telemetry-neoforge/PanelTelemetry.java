package wolfmc.panel;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.mojang.logging.LogUtils;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Properties;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.item.Items;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.ModList;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.server.ServerStartedEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import org.slf4j.Logger;

@Mod(value = "wolfmc_panel_telemetry", dist = Dist.DEDICATED_SERVER)
public final class PanelTelemetry {
    private static final Logger LOGGER = LogUtils.getLogger();
    private static final long SAMPLE_INTERVAL = TimeUnit.SECONDS.toNanos(5);
    private static final Path OUTPUT = Path.of(".wolfmc-telemetry");
    private static final long PID = ProcessHandle.current().pid();
    private final AtomicBoolean writingSample = new AtomicBoolean();
    private boolean playerLatency = true;
    private long nextSample = System.nanoTime();

    public PanelTelemetry() {
        NeoForge.EVENT_BUS.addListener(this::serverStarted);
        NeoForge.EVENT_BUS.addListener(this::samplePlayers);
    }

    private void serverStarted(ServerStartedEvent event) {
        try {
            Properties config = new Properties();
            Path file = Path.of("config", "wolfmc-panel-telemetry.properties");
            if (Files.isRegularFile(file)) {
                try (InputStream input = Files.newInputStream(file)) {
                    config.load(input);
                }
            }
            playerLatency = Boolean.parseBoolean(config.getProperty("playerLatency", "true"));
            exportItems();
            if (playerLatency) write("network.json", playerSample(event.getServer()));
        } catch (IOException | RuntimeException error) {
            LOGGER.error("Wolf MC Panel could not initialize its telemetry files", error);
        }
    }

    private void exportItems() throws IOException {
        JsonArray items = new JsonArray();
        for (var item : BuiltInRegistries.ITEM) {
            if (item == Items.AIR) continue;
            var id = BuiltInRegistries.ITEM.getKey(item);
            var stack = item.getDefaultInstance();
            JsonObject entry = new JsonObject();
            entry.addProperty("id", id.toString());
            entry.addProperty("translationKey", item.getDescriptionId(stack));
            entry.addProperty("fallbackName", "");
            entry.addProperty("maxStackSize", stack.getMaxStackSize());
            items.add(entry);
        }
        JsonArray mods = new JsonArray();
        for (var mod : ModList.get().getMods()) {
            JsonObject entry = new JsonObject();
            entry.addProperty("id", mod.getModId());
            entry.addProperty("name", mod.getDisplayName());
            entry.addProperty("version", mod.getVersion().toString());
            mods.add(entry);
        }
        JsonArray files = new JsonArray();
        try (DirectoryStream<Path> paths = Files.newDirectoryStream(Path.of("mods"), "*.jar")) {
            for (Path jar : paths) {
                if (!Files.isRegularFile(jar)) continue;
                JsonObject entry = new JsonObject();
                entry.addProperty("name", jar.getFileName().toString());
                entry.addProperty("size", Files.size(jar));
                entry.addProperty("modifiedAt", Files.getLastModifiedTime(jar).toMillis());
                files.add(entry);
            }
        }
        JsonObject snapshot = new JsonObject();
        snapshot.addProperty("schema", 1);
        snapshot.addProperty("moduleVersion", "wolfmc-neoforge-1.0.0");
        snapshot.addProperty("minecraftVersion", "1.21.1");
        snapshot.addProperty("generatedAt", System.currentTimeMillis());
        snapshot.add("items", items);
        snapshot.add("mods", mods);
        snapshot.add("modFiles", files);
        write("items.json", snapshot);
        LOGGER.info("Wolf MC Panel exported {} registered items", items.size());
    }

    private void samplePlayers(ServerTickEvent.Post event) {
        long now = System.nanoTime();
        if (!playerLatency || now - nextSample < 0 || !writingSample.compareAndSet(false, true)) return;
        nextSample = now + SAMPLE_INTERVAL;
        JsonObject sample = playerSample(event.getServer());
        Thread.startVirtualThread(() -> {
            try {
                write("network.json", sample);
            } catch (IOException error) {
                LOGGER.warn("Wolf MC Panel could not write a player latency sample: {}", error.getMessage());
            } finally {
                writingSample.set(false);
            }
        });
    }

    private JsonObject playerSample(MinecraftServer server) {
        JsonArray players = new JsonArray();
        for (ServerPlayer player : server.getPlayerList().getPlayers()) {
            JsonObject entry = new JsonObject();
            entry.addProperty("name", player.getGameProfile().getName());
            entry.addProperty("pingMs", player.connection.latency());
            players.add(entry);
        }
        JsonObject sample = new JsonObject();
        sample.addProperty("schema", 1);
        sample.addProperty("pid", PID);
        sample.addProperty("sampledAt", System.currentTimeMillis());
        sample.addProperty("mspt", server.getAverageTickTimeNanos() / 1_000_000.0);
        sample.add("players", players);
        return sample;
    }

    private static void write(String name, JsonObject snapshot) throws IOException {
        Files.createDirectories(OUTPUT);
        Path target = OUTPUT.resolve(name);
        Path temp = Files.createTempFile(OUTPUT, name, ".tmp");
        try {
            Files.writeString(temp, snapshot.toString());
            try {
                Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException error) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
