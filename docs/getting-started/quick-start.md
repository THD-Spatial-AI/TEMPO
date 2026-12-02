# Quick Start

This walk-through builds a two-location model on the map and solves it on Calliope 0.6.8. It takes about ten minutes.

You will build a **City** with electricity demand and a battery, a **Wind Farm** 40 km away, and a power line between them.

!!! tip "Prefer a ready-made model?"
    In **Models**, the Italian, UK and Cambridge Calliope models are available as templates. Or search a region in the [Study Area](../user-guide/study-area.md) tool to build a model from real grid data.

---

## 1. Open Creation

Click **Creation** in the sidebar. The map opens with a tool bar of drawing modes: **Location**, **Link** and **Polyline**. The question-mark button explains each mode.

---

## 2. Place the two locations

1. Choose **Location** mode and click the map near Deggendorf (around 48.83 N, 12.95 E).
2. In the dialog, set **Location Name** to `City`. Latitude and longitude are filled in from your click.
3. Under **Technologies**, add a demand technology and a battery. The demand asks for a value: enter a constant, for example `5000` (kW), or upload a CSV profile.
4. Save the location.
5. Click a second point about 40 km away and create `Wind_Farm` with an onshore wind technology.

Location names are model keys, so each must be unique. The dialog stops you if a name is taken.

---

## 3. Connect them

Choose **Link** mode, click `City`, then click `Wind_Farm`. TEMPO draws the line and sets its length from the coordinates. You can drag a location later; its links update.

---

## 4. Save the model

Click **Save model**. In the dialog:

- **Model Name**: `My First Model`.
- **Time Horizon**: start `2024-01-01`, end `2024-01-07`. One week solves in seconds.
- **Mode**: **Planning (optimise capacity)**.
- **Solver**: leave HiGHS.

The dialog also lists anything the model check found. It never blocks saving. TEMPO saves the model and opens it in **Map View**.

---

## 5. Run it

1. Click **Run** in the sidebar.
2. Check that the model is selected and the framework is **Calliope 0.6.8**.
3. Look at the **Model check** card. Critical problems disable the button; errors ask you to confirm. Each item has a **Fix** link to the place that needs changing.
4. Click **Run Model**.

The log streams while the solver works. A finished run appears under the completed runs with its status.

---

## 6. Look at the results

Open the run in **Results**. The **Overview** tab shows the built capacity, generation and cost. **Dispatch** shows hour by hour how wind, battery and the line meet the city's demand, and **Costs** breaks the objective down by technology and location.

---

## Next

- [Creating a Model](../user-guide/creating-a-model.md): the model check and model management
- [Technologies](../user-guide/technologies.md): the Tech Library and parameters
- [Running Optimization](../user-guide/running-optimization.md): other engines, scenarios, solver options
- [Scenario Studio](../user-guide/scenario-studio.md): year-by-year scenarios
